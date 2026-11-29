package com.casahost.backend.rules.service;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.DeviceCapability;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.devices.entity.ValueType;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.entity.PropertyMembership;
import com.casahost.backend.properties.entity.PropertyRole;
import com.casahost.backend.properties.repository.PropertyMembershipRepository;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.rules.dto.CreateRuleRequest;
import com.casahost.backend.rules.dto.RuleDetailResponse;
import com.casahost.backend.rules.dto.UpdateRuleRequest;
import com.casahost.backend.rules.entity.Rule;
import com.casahost.backend.rules.repository.RuleRepository;
import com.casahost.backend.rules.repository.RuleRuntimeStateRepository;
import com.casahost.backend.rules.entity.RuleComparisonOperator;
import com.casahost.backend.rules.entity.RuleTriggerType;
import com.casahost.backend.scenes.entity.Scene;
import com.casahost.backend.scenes.repository.SceneRepository;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class RuleServiceTest {

    @Mock private RuleRepository ruleRepository;
    @Mock private RuleRuntimeStateRepository ruleRuntimeStateRepository;
    @Mock private SceneRepository sceneRepository;
    @Mock private ControllableDeviceRepository controllableDeviceRepository;
    @Mock private UserRepository userRepository;
    @Mock private PropertyMembershipRepository propertyMembershipRepository;
    @Mock private OwnerPropertyAccessService ownerPropertyAccessService;

    private RuleService ruleService;
    private final ObjectMapper objectMapper = new ObjectMapper();
    private Property property;
    private Scene scene;
    private ControllableDevice temperatureSensor;
    private User actor;

    @BeforeEach
    void setUp() {
        ruleService = new RuleService(ruleRepository, ruleRuntimeStateRepository, sceneRepository,
                controllableDeviceRepository, userRepository, propertyMembershipRepository,
                ownerPropertyAccessService, objectMapper);
        property = Property.builder().id(4L).name("Test Villa").tenantId("tenant-1")
                .address("Road").city("Casablanca").country("Morocco").ownerId(1L).build();
        scene = Scene.builder().id(8L).property(property).name("Cooling").active(true).build();
        temperatureSensor = ControllableDevice.builder().id(11L).propertyId(4L)
                .deviceKey("temperature-11").displayName("Temperature").deviceType(DeviceType.TEMPERATURE_SENSOR)
                .configurationStatus(ConfigurationStatus.ACTIVE)
                .capabilities(List.of(DeviceCapability.builder().capabilityCode(CapabilityCode.READ_TEMPERATURE)
                        .valueType(ValueType.NUMERIC).build()))
                .build();
        actor = User.builder().id(21L).firstName("Owner").lastName("Primary").email("owner@test.local")
                .password("unused").role(com.casahost.backend.users.entity.Role.OWNER).build();

        when(ownerPropertyAccessService.getAuthorizedPropertyForOwner(21L, 4L)).thenReturn(property);
        when(propertyMembershipRepository.findByUserIdAndPropertyIdAndStatus(any(), any(), any()))
                .thenReturn(Optional.of(PropertyMembership.builder().userId(21L).propertyId("4")
                        .role(PropertyRole.OWNER_PRIMARY).status(com.casahost.backend.tenants.entity.MembershipStatus.ACTIVE).build()));
        lenient().when(sceneRepository.findActiveById(8L)).thenReturn(Optional.of(scene));
        lenient().when(controllableDeviceRepository.findById(11L)).thenReturn(Optional.of(temperatureSensor));
        lenient().when(userRepository.findById(21L)).thenReturn(Optional.of(actor));
        lenient().when(ruleRepository.saveAndFlush(any(Rule.class))).thenAnswer(invocation -> {
            Rule rule = invocation.getArgument(0);
            rule.setId(31L);
            if (rule.getVersion() == null) rule.setVersion(0L);
            return rule;
        });
    }

    @Test
    void createsTelemetryRuleAndOnlyInitializesRuntimeBaseline() {
        CreateRuleRequest request = new CreateRuleRequest(4L, 8L, 11L, "Kitchen High Temperature",
                "", "thermometer", true, RuleTriggerType.TELEMETRY_THRESHOLD, "temperature",
                RuleComparisonOperator.GTE, objectMapper.getNodeFactory().numberNode(new BigDecimal("28")),
                objectMapper.getNodeFactory().numberNode(new BigDecimal("27")), 60);

        RuleDetailResponse response = ruleService.create(21L, request);

        assertEquals(31L, response.getId());
        assertEquals("temperature", response.getSourceField());
        assertEquals("28", response.getComparisonValue().asText());
        verify(ruleRuntimeStateRepository).saveAndFlush(any());
        verify(ruleRepository).saveAndFlush(any(Rule.class));
    }

    @Test
    void assistantDraftPreflightUsesCanonicalChecksWithoutPersisting() {
        CreateRuleRequest valid = new CreateRuleRequest(4L, 8L, 11L, "Kitchen temperature",
                null, null, true, RuleTriggerType.TELEMETRY_THRESHOLD, "temperature",
                RuleComparisonOperator.GTE, objectMapper.getNodeFactory().numberNode(28), null, 30);
        ruleService.validateDraft(21L, null, valid);
        verify(ruleRepository, never()).saveAndFlush(any(Rule.class));
        verify(ruleRuntimeStateRepository, never()).saveAndFlush(any());
        valid.setSourceField("unsupported_field");
        assertThrows(CustomException.class, () -> ruleService.validateDraft(21L, null, valid));
        verify(ruleRepository, never()).saveAndFlush(any(Rule.class));
    }

    @Test
    void storesCanonicalConditionTreeAndReturnsItOnlyOnDetail() throws Exception {
        when(controllableDeviceRepository.findAllById(any())).thenReturn(List.of(temperatureSensor));
        CreateRuleRequest request = new CreateRuleRequest(4L, 8L, 11L, "Conditioned temperature",
                null, null, true, RuleTriggerType.TELEMETRY_THRESHOLD, "temperature",
                RuleComparisonOperator.GTE, objectMapper.readTree("28"), null, 0);
        request.setConditionTree(objectMapper.readTree("""
                {"type":"PREDICATE","sourceType":"TELEMETRY","sourceDeviceId":11,
                 "field":"temperature","operator":"GTE","value":28}
                """));

        RuleDetailResponse response = ruleService.create(21L, request);

        ArgumentCaptor<Rule> captor = ArgumentCaptor.forClass(Rule.class);
        verify(ruleRepository).saveAndFlush(captor.capture());
        assertEquals("{\"type\":\"PREDICATE\",\"sourceType\":\"TELEMETRY\",\"sourceDeviceId\":11,\"field\":\"temperature\",\"operator\":\"GTE\",\"value\":28}",
                captor.getValue().getConditionTree());
        assertEquals("temperature", response.getConditionTree().get("field").asText());
        assertTrue(objectMapper.writeValueAsString(response).contains("\"conditionTree\""));
    }

    @Test
    void updatesAndReturnsCanonicalConditionTree() throws Exception {
        Rule existing = Rule.builder().id(31L).property(property).scene(scene).sourceDevice(temperatureSensor)
                .name("Existing").enabled(true).triggerType(RuleTriggerType.TELEMETRY_THRESHOLD)
                .sourceField("temperature").comparisonOperator(RuleComparisonOperator.GTE)
                .comparisonValue("28").valueType(com.casahost.backend.rules.entity.RuleValueType.NUMBER)
                .cooldownSeconds(0).createdByUser(actor).version(3L).build();
        when(ruleRepository.findVisibleById(31L)).thenReturn(Optional.of(existing));
        when(controllableDeviceRepository.findAllById(any())).thenReturn(List.of(temperatureSensor));

        UpdateRuleRequest request = new UpdateRuleRequest();
        request.setPropertyId(4L);
        request.setSceneId(8L);
        request.setSourceDeviceId(11L);
        request.setName("Updated");
        request.setEnabled(true);
        request.setTriggerType(RuleTriggerType.TELEMETRY_THRESHOLD);
        request.setSourceField("temperature");
        request.setComparisonOperator(RuleComparisonOperator.GTE);
        request.setComparisonValue(objectMapper.readTree("28"));
        request.setResetValue(null);
        request.setCooldownSeconds(0);
        request.setVersion(3L);
        request.setConditionTree(objectMapper.readTree(
                "{\"type\":\"PREDICATE\",\"sourceType\":\"TELEMETRY\","
                        + "\"sourceDeviceId\":11,\"field\":\"temperature\","
                        + "\"operator\":\"GTE\",\"value\":30}"));

        RuleDetailResponse response = ruleService.update(21L, 31L, request);

        assertEquals(30, response.getConditionTree().get("value").intValue());
        assertEquals(response.getConditionTree().toString(),
                objectMapper.readTree(existing.getConditionTree()).toString());
    }

    @Test
    void rejectsTelemetryFieldWhenDeviceDoesNotExposeCapability() {
        ControllableDevice light = ControllableDevice.builder().id(12L).propertyId(4L)
                .deviceKey("light-12").displayName("Light").deviceType(DeviceType.LIGHT)
                .configurationStatus(ConfigurationStatus.ACTIVE).capabilities(List.of()).build();
        when(controllableDeviceRepository.findById(12L)).thenReturn(Optional.of(light));
        CreateRuleRequest request = new CreateRuleRequest(4L, 8L, 12L, "Invalid", null, null, true,
                RuleTriggerType.TELEMETRY_THRESHOLD, "temperature", RuleComparisonOperator.GT,
                objectMapper.getNodeFactory().numberNode(28), null, 0);

        CustomException error = assertThrows(CustomException.class, () -> ruleService.create(21L, request));

        assertEquals(HttpStatus.UNPROCESSABLE_ENTITY, error.getStatus());
        assertEquals("RULE_SOURCE_FIELD_NOT_SUPPORTED", error.getError());
        verify(ruleRepository, never()).saveAndFlush(any(Rule.class));
    }

    @Test
    void rejectsCrossPropertySceneWithoutRevealingIt() {
        Property other = Property.builder().id(5L).name("Other").build();
        when(sceneRepository.findActiveById(8L)).thenReturn(Optional.of(
                Scene.builder().id(8L).property(other).name("Foreign").active(true).build()));
        CreateRuleRequest request = new CreateRuleRequest(4L, 8L, 11L, "Cross property", null, null, true,
                RuleTriggerType.TELEMETRY_THRESHOLD, "temperature", RuleComparisonOperator.GT,
                objectMapper.getNodeFactory().numberNode(28), null, 0);

        CustomException error = assertThrows(CustomException.class, () -> ruleService.create(21L, request));

        assertEquals(HttpStatus.NOT_FOUND, error.getStatus());
        assertEquals("SCENE_NOT_FOUND", error.getError());
    }

    @Test
    void rejectsNonsensicalResetDirection() {
        CreateRuleRequest request = new CreateRuleRequest(4L, 8L, 11L, "Invalid reset", null, null, true,
                RuleTriggerType.TELEMETRY_THRESHOLD, "temperature", RuleComparisonOperator.GTE,
                objectMapper.getNodeFactory().numberNode(28), objectMapper.getNodeFactory().numberNode(29), 0);

        CustomException error = assertThrows(CustomException.class, () -> ruleService.create(21L, request));

        assertEquals("INVALID_RULE_RESET_DIRECTION", error.getError());
    }

    @Test
    void rejectsRelationalOperatorForEnumDeviceState() {
        ControllableDevice light = ControllableDevice.builder().id(12L).propertyId(4L)
                .deviceKey("light-12").displayName("Light").deviceType(DeviceType.LIGHT)
                .configurationStatus(ConfigurationStatus.ACTIVE).capabilities(List.of()).build();
        when(controllableDeviceRepository.findById(12L)).thenReturn(Optional.of(light));
        CreateRuleRequest request = new CreateRuleRequest(4L, 8L, 12L, "Invalid state operator", null, null, true,
                RuleTriggerType.DEVICE_STATE_CHANGED, "power", RuleComparisonOperator.GT,
                objectMapper.getNodeFactory().textNode("ON"), null, 0);

        CustomException error = assertThrows(CustomException.class, () -> ruleService.create(21L, request));

        assertEquals("INVALID_RULE_OPERATOR", error.getError());
        verify(ruleRepository, never()).saveAndFlush(any(Rule.class));
    }

    @Test
    void rejectsCrossPropertySourceDeviceWithoutRevealingIt() {
        ControllableDevice foreign = ControllableDevice.builder().id(12L).propertyId(5L)
                .deviceKey("foreign-temperature").displayName("Foreign temperature").deviceType(DeviceType.TEMPERATURE_SENSOR)
                .configurationStatus(ConfigurationStatus.ACTIVE).capabilities(List.of(
                        DeviceCapability.builder().capabilityCode(CapabilityCode.READ_TEMPERATURE)
                                .valueType(ValueType.NUMERIC).build())).build();
        when(controllableDeviceRepository.findById(12L)).thenReturn(Optional.of(foreign));
        CreateRuleRequest request = new CreateRuleRequest(4L, 8L, 12L, "Cross property device", null, null, true,
                RuleTriggerType.TELEMETRY_THRESHOLD, "temperature", RuleComparisonOperator.GT,
                objectMapper.getNodeFactory().numberNode(28), null, 0);

        CustomException error = assertThrows(CustomException.class, () -> ruleService.create(21L, request));

        assertEquals(HttpStatus.NOT_FOUND, error.getStatus());
        assertEquals("DEVICE_NOT_FOUND", error.getError());
    }

    @Test
    void rejectsUnknownTriggerFieldAndNonNumericTelemetryOperator() {
        CreateRuleRequest unknown = new CreateRuleRequest(4L, 8L, 11L, "Unknown field", null, null, true,
                RuleTriggerType.TELEMETRY_THRESHOLD, "pressure", RuleComparisonOperator.GT,
                objectMapper.getNodeFactory().numberNode(28), null, 0);
        CustomException unknownError = assertThrows(CustomException.class, () -> ruleService.create(21L, unknown));
        assertEquals("UNSUPPORTED_RULE_SOURCE_FIELD", unknownError.getError());

        CreateRuleRequest equality = new CreateRuleRequest(4L, 8L, 11L, "Equality threshold", null, null, true,
                RuleTriggerType.TELEMETRY_THRESHOLD, "temperature", RuleComparisonOperator.EQ,
                objectMapper.getNodeFactory().numberNode(28), null, 0);
        CustomException equalityError = assertThrows(CustomException.class, () -> ruleService.create(21L, equality));
        assertEquals("INVALID_RULE_OPERATOR", equalityError.getError());
    }

    @Test
    void rejectsInvalidValueAndCooldown() {
        CreateRuleRequest invalidValue = new CreateRuleRequest(4L, 8L, 11L, "Invalid value", null, null, true,
                RuleTriggerType.TELEMETRY_THRESHOLD, "temperature", RuleComparisonOperator.GT,
                objectMapper.getNodeFactory().textNode("hello"), null, 0);
        CustomException valueError = assertThrows(CustomException.class, () -> ruleService.create(21L, invalidValue));
        assertEquals("INVALID_RULE_VALUE", valueError.getError());

        CreateRuleRequest invalidCooldown = new CreateRuleRequest(4L, 8L, 11L, "Invalid cooldown", null, null, true,
                RuleTriggerType.TELEMETRY_THRESHOLD, "temperature", RuleComparisonOperator.GT,
                objectMapper.getNodeFactory().numberNode(28), null, 604801);
        CustomException cooldownError = assertThrows(CustomException.class, () -> ruleService.create(21L, invalidCooldown));
        assertEquals("INVALID_RULE_COOLDOWN", cooldownError.getError());
    }

    @Test
    void deniesOwnerFamilyRuleManagement() {
        when(propertyMembershipRepository.findByUserIdAndPropertyIdAndStatus(any(), any(), any()))
                .thenReturn(Optional.of(PropertyMembership.builder().userId(21L).propertyId("4")
                        .role(PropertyRole.OWNER_FAMILY)
                        .status(com.casahost.backend.tenants.entity.MembershipStatus.ACTIVE).build()));
        CreateRuleRequest request = new CreateRuleRequest(4L, 8L, 11L, "Family cannot manage", null, null, true,
                RuleTriggerType.TELEMETRY_THRESHOLD, "temperature", RuleComparisonOperator.GT,
                objectMapper.getNodeFactory().numberNode(28), null, 0);

        CustomException error = assertThrows(CustomException.class, () -> ruleService.create(21L, request));

        assertEquals(HttpStatus.FORBIDDEN, error.getStatus());
        assertEquals("RULE_MANAGEMENT_FORBIDDEN", error.getError());
    }
}
