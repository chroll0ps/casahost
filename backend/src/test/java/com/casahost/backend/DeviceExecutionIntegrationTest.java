package com.casahost.backend;

import com.casahost.backend.devices.entity.*;
import com.casahost.backend.devices.repository.*;
import com.casahost.backend.execution.entity.*;
import com.casahost.backend.execution.repository.*;
import com.casahost.backend.execution.service.ControllerConfigService;
import com.casahost.backend.execution.service.DeviceExecutionService;
import com.casahost.backend.devices.service.MqttService;
import com.casahost.backend.permissions.entity.PermissionEffect;
import com.casahost.backend.permissions.entity.PermissionStatus;
import com.casahost.backend.permissions.entity.UserDevicePermission;
import com.casahost.backend.permissions.repository.UserDevicePermissionRepository;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.entity.PropertyMembership;
import com.casahost.backend.properties.entity.PropertyRole;
import com.casahost.backend.properties.repository.PropertyMembershipRepository;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.tenants.entity.MembershipStatus;
import com.casahost.backend.tenants.entity.Tenant;
import com.casahost.backend.tenants.entity.TenantMembership;
import com.casahost.backend.tenants.entity.TenantRole;
import com.casahost.backend.tenants.repository.TenantMembershipRepository;
import com.casahost.backend.tenants.repository.TenantRepository;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@ActiveProfiles("test")
public class DeviceExecutionIntegrationTest {

    @Autowired private TenantRepository tenantRepository;
    @Autowired private TenantMembershipRepository tenantMembershipRepository;
    @Autowired private UserRepository userRepository;
    @Autowired private PropertyRepository propertyRepository;
    @Autowired private PropertyMembershipRepository propertyMembershipRepository;
    @Autowired private ControllableDeviceRepository controllableDeviceRepository;
    @Autowired private ControllerNodeRepository controllerNodeRepository;
    @Autowired private DeviceCapabilityRepository deviceCapabilityRepository;
    @Autowired private UserDevicePermissionRepository userDevicePermissionRepository;
    @Autowired private DeviceCommandRepository deviceCommandRepository;
    @Autowired private DeviceControllerBindingRepository deviceControllerBindingRepository;
    @Autowired private DeviceOperationalStateRepository deviceOperationalStateRepository;
    @Autowired private ControllerOperationalStateRepository controllerOperationalStateRepository;

    @Autowired private ControllerConfigService controllerConfigService;
    @Autowired private DeviceExecutionService deviceExecutionService;
    @Autowired private PlatformTransactionManager transactionManager;
    @MockBean private MqttService mqttService;

    private Tenant tenantA;
    private User ownerA;
    private Property propertyA;
    private ControllerNode controllerA1;
    private ControllableDevice deviceLightA;

    @BeforeEach
    void setUp() {
        org.mockito.Mockito.when(mqttService.publishCommand(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyString()))
                .thenReturn(MqttService.PublishResult.MQTT_PUBLISH_ACCEPTED);
        tenantA = tenantRepository.save(Tenant.builder()
                .id("tenant-exec-a")
                .code("test-exec-a")
                .name("Tenant Execution Test")
                .build());

        ownerA = userRepository.save(User.builder()
                .email("owner_exec_a@casahost.test")
                .firstName("Anas")
                .lastName("Owner")
                .password("encoded_pass")
                .role(Role.OWNER)
                .build());

        tenantMembershipRepository.save(TenantMembership.builder()
                .tenantId(tenantA.getId())
                .userId(ownerA.getId())
                .role(TenantRole.MEMBER)
                .status(MembershipStatus.ACTIVE)
                .build());

        propertyA = propertyRepository.save(Property.builder()
                .name("Villa Casablanca Exec")
                .address("Coastal Road 1")
                .city("Casablanca")
                .country("Morocco")
                .tenantId(tenantA.getId())
                .ownerId(ownerA.getId())
                .build());

        propertyMembershipRepository.save(PropertyMembership.builder()
                .propertyId(String.valueOf(propertyA.getId()))
                .userId(ownerA.getId())
                .role(PropertyRole.OWNER_PRIMARY)
                .status(MembershipStatus.ACTIVE)
                .build());

        controllerA1 = controllerNodeRepository.save(ControllerNode.builder()
                .controllerKey("ctrl_exec_a1")
                .name("Bedroom Controller A1")
                .controllerType(ControllerNodeType.ESP32)
                .propertyId(propertyA.getId())
                .configurationVersion(1L)
                .status(ControllerStatus.ACTIVE)
                .build());

        deviceLightA = controllableDeviceRepository.save(ControllableDevice.builder()
                .deviceKey("dev_exec_light_a1")
                .displayName("Bedroom Main Light")
                .deviceType(DeviceType.LIGHT)
                .propertyId(propertyA.getId())
                .controllerNodeId(controllerA1.getId())
                .configurationStatus(ConfigurationStatus.ACTIVE)
                .build());

        deviceCapabilityRepository.save(DeviceCapability.builder()
                .controllableDevice(deviceLightA)
                .capabilityCode(CapabilityCode.TURN_ON)
                .valueType(ValueType.ACTION)
                .build());

        deviceCapabilityRepository.save(DeviceCapability.builder()
                .controllableDevice(deviceLightA)
                .capabilityCode(CapabilityCode.TURN_OFF)
                .valueType(ValueType.ACTION)
                .build());

        deviceControllerBindingRepository.save(DeviceControllerBinding.builder()
                .controllableDeviceId(deviceLightA.getId())
                .bindingType(BindingType.RELAY)
                .bindingConfig("{\"channel\":1}")
                .build());
    }

    @Test
    @DisplayName("EXEC_01: Precondition check fails for offline controller with zero DB command creation")
    void testOfflineControllerPreconditionFailure() {
        assertThrows(IllegalStateException.class, () -> {
            deviceExecutionService.executeOwnerCommand(ownerA.getId(), deviceLightA.getId(), "TURN_ON", null);
        });

        List<DeviceCommand> cmds = deviceCommandRepository.findByControllableDeviceIdOrderByRequestedAtDesc(deviceLightA.getId());
        assertTrue(cmds.isEmpty());
    }

    @Test
    @DisplayName("EXEC_02: Successful command execution lifecycle (PENDING -> SENT -> SUCCESS ACK)")
    void testSuccessfulCommandLifecycle() {
        controllerOperationalStateRepository.save(ControllerOperationalState.builder()
                .controllerNodeId(controllerA1.getId())
                .availabilityStatus(ControllerAvailability.ONLINE)
                .appliedConfigurationVersion(1L)
                .lastSeenAt(Instant.now())
                .build());

        Map<String, Object> result = deviceExecutionService.executeOwnerCommand(ownerA.getId(), deviceLightA.getId(), "TURN_ON", null);
        assertNotNull(result.get("requestId"));
        assertEquals("SENT", result.get("status"));

        String requestId = (String) result.get("requestId");
        DeviceCommand cmd = deviceCommandRepository.findByRequestId(requestId).orElseThrow();
        assertTrue(cmd.getStatus() == CommandStatus.SENT || cmd.getStatus() == CommandStatus.PENDING,
                "the durable hand-off may still be awaiting the asynchronous SENT transition");

        deviceExecutionService.handleCommandAck("ctrl_exec_a1", requestId, "SUCCESS", null);

        DeviceCommand completedCmd = deviceCommandRepository.findByRequestId(requestId).orElseThrow();
        assertEquals(CommandStatus.SUCCESS, completedCmd.getStatus());
        assertNotNull(completedCmd.getAcknowledgedAt());
        assertNotNull(completedCmd.getCompletedAt());
    }

    @Test
    @DisplayName("EXEC_02B: Post-mutation exception rolls back the enclosing transaction")
    void testPostMutationExceptionRollsBackEnclosingTransaction() {
        String requestId = "cmd_rollback_" + System.nanoTime();
        TransactionTemplate transaction = new TransactionTemplate(transactionManager);

        assertThrows(IllegalStateException.class, () -> transaction.executeWithoutResult(status -> {
            deviceCommandRepository.save(DeviceCommand.builder()
                    .requestId(requestId)
                    .controllableDeviceId(deviceLightA.getId())
                    .controllerNodeId(controllerA1.getId())
                    .requestedByUserId(ownerA.getId())
                    .capabilityCode("TURN_ON")
                    .status(CommandStatus.PENDING)
                    .requestedAt(Instant.now())
                    .expiresAt(Instant.now().plusSeconds(60))
                    .build());
            deviceCommandRepository.flush();
            throw new IllegalStateException("controlled post-mutation failure");
        }));

        assertTrue(deviceCommandRepository.findByRequestId(requestId).isEmpty(),
                "the enclosing transaction must not leave a partial command row");
    }

    @Test
    @DisplayName("EXEC_03: Controller CONFIG reconciliation increments configurationVersion and applies CONFIG_ACK")
    void testControllerConfigReconciliation() {
        assertEquals(1L, controllerA1.getConfigurationVersion());

        controllerConfigService.reconcileAndPublishConfig(controllerA1.getId());

        ControllerNode updatedNode = controllerNodeRepository.findById(controllerA1.getId()).orElseThrow();
        assertEquals(2L, updatedNode.getConfigurationVersion());

        controllerConfigService.handleConfigAck("ctrl_exec_a1", 2L, "APPLIED", null);

        ControllerOperationalState state = controllerOperationalStateRepository.findByControllerNodeId(controllerA1.getId()).orElseThrow();
        assertEquals(2L, state.getAppliedConfigurationVersion());
        assertNotNull(state.getLastSeenAt());
    }

    @Test
    @DisplayName("EXEC_04: Device state confirmed updates last_confirmed_at ONLY on valid STATE message")
    void testConfirmedDeviceState() {
        DeviceOperationalState initialState = deviceOperationalStateRepository.findByControllableDeviceId(deviceLightA.getId()).orElse(null);
        assertNull(initialState);

        deviceExecutionService.handleDeviceTelemetry("ctrl_exec_a1", "dev_exec_light_a1", "{\"voltage\":220}");
        DeviceOperationalState teleState = deviceOperationalStateRepository.findByControllableDeviceId(deviceLightA.getId()).orElseThrow();
        assertNull(teleState.getLastConfirmedAt());
        assertTrue(teleState.getLatestTelemetry().contains("voltage"));

        deviceExecutionService.handleDeviceState("ctrl_exec_a1", "dev_exec_light_a1", "{\"power\":\"ON\"}");
        DeviceOperationalState confirmedState = deviceOperationalStateRepository.findByControllableDeviceId(deviceLightA.getId()).orElseThrow();
        assertNotNull(confirmedState.getLastConfirmedAt());
        assertTrue(confirmedState.getStatePayload().contains("ON"));
    }

    @Test
    @DisplayName("EXEC_05: Expiration sweep marks past-expiry commands as TIMEOUT with completedAt set")
    void testCommandTimeoutSweep() {
        deviceCommandRepository.save(DeviceCommand.builder()
                .requestId("cmd_expired_test_01")
                .controllableDeviceId(deviceLightA.getId())
                .controllerNodeId(controllerA1.getId())
                .requestedByUserId(ownerA.getId())
                .capabilityCode("TURN_ON")
                .status(CommandStatus.SENT)
                .requestedAt(Instant.now().minusSeconds(30))
                .expiresAt(Instant.now().minusSeconds(10))
                .build());

        deviceExecutionService.sweepExpiredCommands();

        DeviceCommand swept = deviceCommandRepository.findByRequestId("cmd_expired_test_01").orElseThrow();
        assertEquals(CommandStatus.TIMEOUT, swept.getStatus());
        assertNotNull(swept.getCompletedAt());
        assertEquals("TTL_EXPIRED", swept.getFailureCode());
    }

    @Test
    @DisplayName("EXEC_06: Zero-Code Add New Device Test (Admin adds device, config increments, zero code changes)")
    void testZeroCodeAddNewDevice() {
        ControllableDevice light2 = controllableDeviceRepository.save(ControllableDevice.builder()
                .deviceKey("dev_exec_light_a2")
                .displayName("Bedroom Light 2")
                .deviceType(DeviceType.LIGHT)
                .propertyId(propertyA.getId())
                .controllerNodeId(controllerA1.getId())
                .configurationStatus(ConfigurationStatus.ACTIVE)
                .build());

        deviceControllerBindingRepository.save(DeviceControllerBinding.builder()
                .controllableDeviceId(light2.getId())
                .bindingType(BindingType.RELAY)
                .bindingConfig("{\"channel\":2}")
                .build());

        controllerConfigService.reconcileAndPublishConfig(controllerA1.getId());

        ControllerNode updatedNode = controllerNodeRepository.findById(controllerA1.getId()).orElseThrow();
        assertEquals(2L, updatedNode.getConfigurationVersion());

        controllerConfigService.handleConfigAck("ctrl_exec_a1", 2L, "APPLIED", null);

        ControllerOperationalState state = controllerOperationalStateRepository.findByControllerNodeId(controllerA1.getId()).orElseThrow();
        assertEquals(2L, state.getAppliedConfigurationVersion());
    }
}
