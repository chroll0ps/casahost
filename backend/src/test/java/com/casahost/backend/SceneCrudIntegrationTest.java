package com.casahost.backend;

import com.casahost.backend.auth.entity.EntitlementStatus;
import com.casahost.backend.auth.entity.OwnerPortalEntitlement;
import com.casahost.backend.auth.repository.OwnerPortalEntitlementRepository;
import com.casahost.backend.devices.entity.*;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.DeviceCapabilityRepository;
import com.casahost.backend.devices.service.MqttService;
import com.casahost.backend.execution.repository.DeviceCommandRepository;
import com.casahost.backend.properties.entity.*;
import com.casahost.backend.properties.repository.PropertyMembershipRepository;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.scenes.entity.Scene;
import com.casahost.backend.scenes.repository.SceneRepository;
import com.casahost.backend.tenants.entity.*;
import com.casahost.backend.tenants.repository.TenantMembershipRepository;
import com.casahost.backend.tenants.repository.TenantRepository;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.boot.test.mock.mockito.SpyBean;

import java.util.Map;

import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.containsStringIgnoringCase;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@Transactional
class SceneCrudIntegrationTest extends BaseIntegrationTest {

    @Autowired MockMvc mockMvc;
    @Autowired ObjectMapper objectMapper;
    @Autowired UserRepository userRepository;
    @Autowired TenantRepository tenantRepository;
    @Autowired TenantMembershipRepository tenantMembershipRepository;
    @Autowired OwnerPortalEntitlementRepository entitlementRepository;
    @Autowired PropertyRepository propertyRepository;
    @Autowired PropertyMembershipRepository propertyMembershipRepository;
    @Autowired ControllableDeviceRepository deviceRepository;
    @Autowired DeviceCapabilityRepository capabilityRepository;
    @Autowired SceneRepository sceneRepository;
    @Autowired DeviceCommandRepository deviceCommandRepository;
    @SpyBean MqttService mqttService;

    private User owner;
    private User family;
    private Property property;
    private ControllableDevice light;

    @BeforeEach
    void setUp() {
        owner = userRepository.save(User.builder().email("scene-owner@test").firstName("Scene").lastName("Owner")
                .password("encoded").role(Role.OWNER).build());
        family = userRepository.save(User.builder().email("scene-family@test").firstName("Scene").lastName("Family")
                .password("encoded").role(Role.OWNER).build());
        Tenant tenant = tenantRepository.save(Tenant.builder().id("scene-tenant").name("Scene Tenant").code("SCENE").build());
        tenantMembershipRepository.save(TenantMembership.builder().userId(owner.getId()).tenantId(tenant.getId())
                .role(TenantRole.MEMBER).status(MembershipStatus.ACTIVE).build());
        tenantMembershipRepository.save(TenantMembership.builder().userId(family.getId()).tenantId(tenant.getId())
                .role(TenantRole.MEMBER).status(MembershipStatus.ACTIVE).build());
        entitlementRepository.save(OwnerPortalEntitlement.builder().userId(owner.getId()).tenantId(tenant.getId())
                .status(EntitlementStatus.ACTIVE).invitationStatus("CONSUMED").build());
        entitlementRepository.save(OwnerPortalEntitlement.builder().userId(family.getId()).tenantId(tenant.getId())
                .status(EntitlementStatus.ACTIVE).invitationStatus("CONSUMED").build());
        property = propertyRepository.save(Property.builder().tenantId(tenant.getId()).name("Scene Villa")
                .address("1 Main Street").city("Casablanca").country("Morocco").ownerId(owner.getId())
                .status(PropertyStatus.ACTIVE).type(PropertyType.VILLA).build());
        propertyMembershipRepository.save(PropertyMembership.builder().userId(owner.getId()).propertyId(String.valueOf(property.getId()))
                .role(PropertyRole.OWNER_PRIMARY).status(MembershipStatus.ACTIVE).build());
        propertyMembershipRepository.save(PropertyMembership.builder().userId(family.getId()).propertyId(String.valueOf(property.getId()))
                .role(PropertyRole.OWNER_FAMILY).status(MembershipStatus.ACTIVE).build());
        light = deviceRepository.save(ControllableDevice.builder().deviceKey("scene-light").displayName("Scene Light")
                .deviceType(DeviceType.LIGHT).propertyId(property.getId()).configurationStatus(ConfigurationStatus.ACTIVE).build());
        capabilityRepository.save(DeviceCapability.builder().controllableDevice(light).capabilityCode(CapabilityCode.TURN_ON)
                .valueType(ValueType.ACTION).build());
        capabilityRepository.save(DeviceCapability.builder().controllableDevice(light).capabilityCode(CapabilityCode.SET_BRIGHTNESS)
                .valueType(ValueType.NUMERIC).minValue(java.math.BigDecimal.ZERO).maxValue(java.math.BigDecimal.valueOf(100)).build());
        clearInvocations(mqttService);
    }

    private String createPayload() throws Exception {
        return objectMapper.writeValueAsString(Map.of(
                "propertyId", property.getId(), "name", "Welcome", "description", "Entry lighting",
                "actions", new Object[]{Map.of("deviceId", light.getId(), "capabilityCode", "TURN_ON",
                        "parameters", Map.of(), "executionOrder", 1, "enabled", true)}));
    }

    @Test
    @WithMockUser(username = "scene-owner@test", roles = "OWNER")
    void ownerPrimaryCanCreateReadUpdateAndArchiveSceneWithoutCommands() throws Exception {
        String response = mockMvc.perform(post("/api/owner/scenes").contentType(MediaType.APPLICATION_JSON).content(createPayload()))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.name", is("Welcome")))
                .andExpect(jsonPath("$.actions", hasSize(1))).andReturn().getResponse().getContentAsString();
        long sceneId = objectMapper.readTree(response).get("id").asLong();
        long version = objectMapper.readTree(response).get("version").asLong();

        mockMvc.perform(get("/api/owner/scenes")).andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(1)));
        mockMvc.perform(get("/api/owner/scenes/" + sceneId)).andExpect(status().isOk())
                .andExpect(jsonPath("$.actions[0].deviceKey", is("scene-light")));

        String update = objectMapper.writeValueAsString(Map.of("propertyId", property.getId(), "name", "Welcome Updated",
                "active", true, "version", version, "actions", new Object[]{Map.of("deviceId", light.getId(),
                        "capabilityCode", "TURN_ON", "parameters", Map.of(), "executionOrder", 1, "enabled", true)}));
        mockMvc.perform(put("/api/owner/scenes/" + sceneId).contentType(MediaType.APPLICATION_JSON).content(update))
                .andExpect(status().isOk()).andExpect(jsonPath("$.name", is("Welcome Updated")));
        mockMvc.perform(delete("/api/owner/scenes/" + sceneId)).andExpect(status().isNoContent());
        mockMvc.perform(get("/api/owner/scenes/" + sceneId)).andExpect(status().isNotFound());
        org.junit.jupiter.api.Assertions.assertEquals(1, sceneRepository.count());
        org.junit.jupiter.api.Assertions.assertTrue(sceneRepository.findActiveById(sceneId).isEmpty());
    }

    @Test
    @WithMockUser(username = "scene-owner@test", roles = "OWNER")
    void sceneListTreatsMissingBlankAndWhitespaceSearchAsNoSearch() throws Exception {
        sceneRepository.saveAndFlush(Scene.builder().property(property).name("Good Night")
                .description("Entry lighting").createdBy(owner.getId()).active(true).build());
        sceneRepository.saveAndFlush(Scene.builder().property(property).name("Day Mode")
                .description("Morning lighting").createdBy(owner.getId()).active(false).build());

        String withoutSearch = mockMvc.perform(get("/api/owner/scenes"))
                .andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(2)))
                .andReturn().getResponse().getContentAsString();
        String withProperty = mockMvc.perform(get("/api/owner/scenes").param("propertyId", property.getId().toString()))
                .andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(2)))
                .andReturn().getResponse().getContentAsString();
        String withEmptySearch = mockMvc.perform(get("/api/owner/scenes").param("q", ""))
                .andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(2)))
                .andReturn().getResponse().getContentAsString();
        String withWhitespaceSearch = mockMvc.perform(get("/api/owner/scenes").param("q", "   "))
                .andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(2)))
                .andReturn().getResponse().getContentAsString();

        org.junit.jupiter.api.Assertions.assertEquals(withoutSearch, withProperty);
        org.junit.jupiter.api.Assertions.assertEquals(withoutSearch, withEmptySearch);
        org.junit.jupiter.api.Assertions.assertEquals(withoutSearch, withWhitespaceSearch);

        mockMvc.perform(get("/api/owner/scenes").param("q", "Good Night"))
                .andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].name", is("Good Night")));
        mockMvc.perform(get("/api/owner/scenes").param("q", "Morning"))
                .andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].name", is("Day Mode")));
        mockMvc.perform(get("/api/owner/scenes").param("q", "does-not-exist"))
                .andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(0)));
        mockMvc.perform(get("/api/owner/scenes").param("propertyId", property.getId().toString())
                        .param("active", "true"))
                .andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].name", is("Good Night")));
        mockMvc.perform(get("/api/owner/scenes").param("propertyId", property.getId().toString())
                        .param("active", "true").param("q", "Good"))
                .andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].name", is("Good Night")));
    }

    @Test
    void ownerSceneExecutionPreflightAllowsIdempotencyKey() throws Exception {
        mockMvc.perform(options("/api/owner/scenes/2/execute")
                        .header("Origin", "http://localhost:3000")
                        .header("Access-Control-Request-Method", "POST")
                        .header("Access-Control-Request-Headers", "authorization,content-type,idempotency-key"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:3000"))
                .andExpect(header().string("Access-Control-Allow-Methods", containsString("POST")))
                .andExpect(header().string("Access-Control-Allow-Headers", containsStringIgnoringCase("Idempotency-Key")));
    }

    @Test
    @WithMockUser(username = "scene-family@test", roles = "OWNER")
    void familyOwnerCanViewButCannotManageScenes() throws Exception {
        Scene scene = sceneRepository.save(Scene.builder().property(property).name("Existing").createdBy(owner.getId()).build());
        mockMvc.perform(get("/api/owner/scenes/" + scene.getId())).andExpect(status().isOk());
        mockMvc.perform(post("/api/owner/scenes").contentType(MediaType.APPLICATION_JSON).content(createPayload()))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code", is("SCENE_MANAGEMENT_FORBIDDEN")));
    }

    @Test
    @WithMockUser(username = "scene-owner@test", roles = "OWNER")
    void invalidCrossPropertyAndCapabilityActionsAreRejected() throws Exception {
        String invalid = objectMapper.writeValueAsString(Map.of("propertyId", property.getId(), "name", "Bad",
                "actions", new Object[]{Map.of("deviceId", light.getId(), "capabilityCode", "READ_GAS",
                        "parameters", Map.of(), "executionOrder", 1)}));
        mockMvc.perform(post("/api/owner/scenes").contentType(MediaType.APPLICATION_JSON).content(invalid))
                .andExpect(status().isUnprocessableEntity()).andExpect(jsonPath("$.code", is("UNSUPPORTED_CAPABILITY")));
    }

    @Test
    @WithMockUser(username = "scene-owner@test", roles = "OWNER")
    void crossPropertyDeviceAndForeignSceneAreHidden() throws Exception {
        tenantRepository.save(Tenant.builder().id("scene-other-tenant").name("Other Tenant")
                .code("OTHER").status(TenantStatus.ACTIVE).tier(TenantTier.ENTERPRISE).build());
        Property otherTenantProperty = propertyRepository.save(Property.builder().tenantId("scene-other-tenant")
                .name("Other Tenant Villa").address("2 Main Street").city("Rabat").country("Morocco")
                .ownerId(owner.getId()).status(PropertyStatus.ACTIVE).type(PropertyType.VILLA).build());
        ControllableDevice foreignLight = deviceRepository.save(ControllableDevice.builder().deviceKey("foreign-light")
                .displayName("Foreign Light").deviceType(DeviceType.LIGHT).propertyId(otherTenantProperty.getId())
                .configurationStatus(ConfigurationStatus.ACTIVE).build());
        capabilityRepository.save(DeviceCapability.builder().controllableDevice(foreignLight)
                .capabilityCode(CapabilityCode.TURN_ON).valueType(ValueType.ACTION).build());

        String crossProperty = objectMapper.writeValueAsString(Map.of("propertyId", property.getId(), "name", "Cross property",
                "actions", new Object[]{Map.of("deviceId", foreignLight.getId(), "capabilityCode", "TURN_ON",
                        "parameters", Map.of(), "executionOrder", 1)}));
        mockMvc.perform(post("/api/owner/scenes").contentType(MediaType.APPLICATION_JSON).content(crossProperty))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code", is("SCENE_DEVICE_PROPERTY_MISMATCH")));

        Scene foreignScene = sceneRepository.saveAndFlush(Scene.builder().property(otherTenantProperty)
                .name("Hidden scene").createdBy(owner.getId()).build());
        mockMvc.perform(get("/api/owner/scenes")).andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(0)));
        mockMvc.perform(get("/api/owner/scenes/" + foreignScene.getId())).andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code", is("SCENE_NOT_FOUND")));
    }

    @Test
    @WithMockUser(username = "scene-owner@test", roles = "OWNER")
    void malformedParametersAndInvalidOrderAreRejected() throws Exception {
        String malformed = objectMapper.writeValueAsString(Map.of("propertyId", property.getId(), "name", "Bad parameters",
                "actions", new Object[]{Map.of("deviceId", light.getId(), "capabilityCode", "SET_BRIGHTNESS",
                        "parameters", Map.of("brightness", "not-a-number"), "executionOrder", 1)}));
        mockMvc.perform(post("/api/owner/scenes").contentType(MediaType.APPLICATION_JSON).content(malformed))
                .andExpect(status().isUnprocessableEntity()).andExpect(jsonPath("$.code", is("INVALID_SCENE_PARAMETERS")));

        String invalidOrder = objectMapper.writeValueAsString(Map.of("propertyId", property.getId(), "name", "Bad order",
                "actions", new Object[]{Map.of("deviceId", light.getId(), "capabilityCode", "TURN_ON",
                        "parameters", Map.of(), "executionOrder", 0)}));
        mockMvc.perform(post("/api/owner/scenes").contentType(MediaType.APPLICATION_JSON).content(invalidOrder))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code", is("VALIDATION_ERROR")));
    }

    @Test
    @WithMockUser(username = "scene-family@test", roles = "OWNER")
    void familyOwnerCannotUpdateOrDelete() throws Exception {
        Scene scene = sceneRepository.saveAndFlush(Scene.builder().property(property).name("Protected")
                .createdBy(owner.getId()).build());
        String update = objectMapper.writeValueAsString(Map.of("propertyId", property.getId(), "name", "Attempted update",
                "version", scene.getVersion(), "actions", new Object[]{}));
        mockMvc.perform(put("/api/owner/scenes/" + scene.getId()).contentType(MediaType.APPLICATION_JSON).content(update))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code", is("SCENE_MANAGEMENT_FORBIDDEN")));
        mockMvc.perform(delete("/api/owner/scenes/" + scene.getId()))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code", is("SCENE_MANAGEMENT_FORBIDDEN")));
    }

    @Test
    @WithMockUser(username = "scene-owner@test", roles = "OWNER")
    void staleVersionReturnsConflictAndCrudHasNoCommandOrMqttSideEffects() throws Exception {
        long commandsBefore = deviceCommandRepository.count();
        String response = mockMvc.perform(post("/api/owner/scenes").contentType(MediaType.APPLICATION_JSON).content(createPayload()))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        long sceneId = objectMapper.readTree(response).get("id").asLong();
        long version = objectMapper.readTree(response).get("version").asLong();
        String update = objectMapper.writeValueAsString(Map.of("propertyId", property.getId(), "name", "First update",
                "version", version, "actions", new Object[]{Map.of("deviceId", light.getId(), "capabilityCode", "TURN_ON",
                        "parameters", Map.of(), "executionOrder", 1)}));
        mockMvc.perform(put("/api/owner/scenes/" + sceneId).contentType(MediaType.APPLICATION_JSON).content(update))
                .andExpect(status().isOk());
        mockMvc.perform(put("/api/owner/scenes/" + sceneId).contentType(MediaType.APPLICATION_JSON).content(update))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code", is("SCENE_VERSION_CONFLICT")));
        mockMvc.perform(delete("/api/owner/scenes/" + sceneId)).andExpect(status().isNoContent());

        org.junit.jupiter.api.Assertions.assertEquals(commandsBefore, deviceCommandRepository.count());
        verify(mqttService, never()).publishMessage(anyString(), anyString());
        verify(mqttService, never()).publishRetainedMessage(anyString(), anyString());
    }
}
