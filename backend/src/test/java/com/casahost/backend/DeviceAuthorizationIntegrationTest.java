package com.casahost.backend;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.dto.OwnerDeviceResponse;
import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.DeviceCapability;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.DeviceCapabilityRepository;
import com.casahost.backend.permissions.dto.AdminUserDeviceCommandPermissionRequest;
import com.casahost.backend.permissions.dto.AdminUserDevicePermissionRequest;
import com.casahost.backend.permissions.dto.AdminUserDevicePermissionResponse;
import com.casahost.backend.permissions.dto.PermissionSimulationRequest;
import com.casahost.backend.permissions.dto.PermissionSimulationResponse;
import com.casahost.backend.permissions.entity.PermissionEffect;
import com.casahost.backend.permissions.entity.PermissionStatus;
import com.casahost.backend.permissions.entity.UserDevicePermission;
import com.casahost.backend.permissions.repository.UserDevicePermissionRepository;
import com.casahost.backend.permissions.service.AdminUserDevicePermissionService;
import com.casahost.backend.permissions.service.DeviceAuthorizationService;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.entity.PropertyMembership;
import com.casahost.backend.properties.entity.PropertyRole;
import com.casahost.backend.properties.entity.PropertyStatus;
import com.casahost.backend.properties.repository.PropertyMembershipRepository;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.properties.service.PropertyService;
import com.casahost.backend.rooms.entity.Room;
import com.casahost.backend.rooms.entity.RoomType;
import com.casahost.backend.rooms.repository.RoomRepository;
import com.casahost.backend.tenants.entity.MembershipStatus;
import com.casahost.backend.tenants.entity.Tenant;
import com.casahost.backend.tenants.entity.TenantMembership;
import com.casahost.backend.tenants.repository.TenantMembershipRepository;
import com.casahost.backend.tenants.repository.TenantRepository;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

@Transactional
public class DeviceAuthorizationIntegrationTest extends BaseIntegrationTest {

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private TenantRepository tenantRepository;

    @Autowired
    private TenantMembershipRepository tenantMembershipRepository;

    @Autowired
    private PropertyRepository propertyRepository;

    @Autowired
    private PropertyMembershipRepository propertyMembershipRepository;

    @Autowired
    private RoomRepository roomRepository;

    @Autowired
    private ControllableDeviceRepository controllableDeviceRepository;

    @Autowired
    private DeviceCapabilityRepository deviceCapabilityRepository;

    @Autowired
    private UserDevicePermissionRepository userDevicePermissionRepository;

    @Autowired
    private DeviceAuthorizationService deviceAuthorizationService;

    @Autowired
    private AdminUserDevicePermissionService adminUserDevicePermissionService;

    @Autowired
    private PropertyService propertyService;

    private User primaryOwner;
    private User familyOwner;
    private Property propertyA;
    private Property propertyB;
    private Room roomA1;
    private ControllableDevice acDevice;
    private ControllableDevice lockDevice;
    private ControllableDevice tempSensor;

    @BeforeEach
    void setUp() {
        // Ensure tenants exist
        if (!tenantRepository.existsById("tenant-test-a")) {
            tenantRepository.save(Tenant.builder().id("tenant-test-a").code("test-a").name("Tenant A").build());
        }
        if (!tenantRepository.existsById("tenant-test-b")) {
            tenantRepository.save(Tenant.builder().id("tenant-test-b").code("test-b").name("Tenant B").build());
        }

        // Users
        primaryOwner = userRepository.save(User.builder()
                .email("primary@casahost.test")
                .firstName("Primary")
                .lastName("Owner")
                .password("encoded_pass")
                .role(Role.OWNER)
                .build());

        familyOwner = userRepository.save(User.builder()
                .email("family@casahost.test")
                .firstName("Family")
                .lastName("Owner")
                .password("encoded_pass")
                .role(Role.OWNER)
                .build());

        // Tenant Memberships
        tenantMembershipRepository.save(TenantMembership.builder()
                .tenantId("tenant-test-a")
                .userId(primaryOwner.getId())
                .status(MembershipStatus.ACTIVE)
                .role(com.casahost.backend.tenants.entity.TenantRole.MEMBER)
                .build());

        tenantMembershipRepository.save(TenantMembership.builder()
                .tenantId("tenant-test-a")
                .userId(familyOwner.getId())
                .status(MembershipStatus.ACTIVE)
                .role(com.casahost.backend.tenants.entity.TenantRole.MEMBER)
                .build());

        // Properties
        propertyA = propertyRepository.save(Property.builder()
                .name("Villa Oceanic Auth")
                .address("Ocean Road 1")
                .city("Casablanca")
                .country("Morocco")
                .tenantId("tenant-test-a")
                .status(PropertyStatus.ACTIVE)
                .ownerId(primaryOwner.getId())
                .build());

        propertyB = propertyRepository.save(Property.builder()
                .name("Atlas Villa Auth")
                .address("Mountain Way")
                .city("Marrakech")
                .country("Morocco")
                .tenantId("tenant-test-b")
                .status(PropertyStatus.ACTIVE)
                .ownerId(102L)
                .build());

        // Property Memberships
        propertyMembershipRepository.save(PropertyMembership.builder()
                .userId(primaryOwner.getId())
                .propertyId(String.valueOf(propertyA.getId()))
                .role(PropertyRole.OWNER_PRIMARY)
                .status(MembershipStatus.ACTIVE)
                .validFrom(LocalDateTime.now())
                .build());

        propertyMembershipRepository.save(PropertyMembership.builder()
                .userId(familyOwner.getId())
                .propertyId(String.valueOf(propertyA.getId()))
                .role(PropertyRole.OWNER_FAMILY)
                .status(MembershipStatus.ACTIVE)
                .validFrom(LocalDateTime.now())
                .build());

        // Rooms
        roomA1 = roomRepository.save(Room.builder()
                .name("Living Room")
                .type(RoomType.LIVING_ROOM)
                .propertyId(propertyA.getId())
                .build());

        // Devices
        acDevice = controllableDeviceRepository.save(ControllableDevice.builder()
                .deviceKey("dev_ac_001")
                .displayName("Living Room AC")
                .deviceType(DeviceType.AIR_CONDITIONER)
                .configurationStatus(ConfigurationStatus.ACTIVE)
                .propertyId(propertyA.getId())
                .roomId(roomA1.getId())
                .build());

        deviceCapabilityRepository.save(DeviceCapability.builder().controllableDevice(acDevice).capabilityCode(CapabilityCode.TURN_ON).valueType(com.casahost.backend.devices.entity.ValueType.ACTION).build());
        deviceCapabilityRepository.save(DeviceCapability.builder().controllableDevice(acDevice).capabilityCode(CapabilityCode.TURN_OFF).valueType(com.casahost.backend.devices.entity.ValueType.ACTION).build());
        deviceCapabilityRepository.save(DeviceCapability.builder().controllableDevice(acDevice).capabilityCode(CapabilityCode.SET_TEMPERATURE).valueType(com.casahost.backend.devices.entity.ValueType.NUMERIC).build());

        lockDevice = controllableDeviceRepository.save(ControllableDevice.builder()
                .deviceKey("dev_lock_001")
                .displayName("Front Door Lock")
                .deviceType(DeviceType.DOOR_LOCK)
                .configurationStatus(ConfigurationStatus.ACTIVE)
                .propertyId(propertyA.getId())
                .roomId(roomA1.getId())
                .build());

        deviceCapabilityRepository.save(DeviceCapability.builder().controllableDevice(lockDevice).capabilityCode(CapabilityCode.LOCK).valueType(com.casahost.backend.devices.entity.ValueType.ACTION).build());
        deviceCapabilityRepository.save(DeviceCapability.builder().controllableDevice(lockDevice).capabilityCode(CapabilityCode.UNLOCK).valueType(com.casahost.backend.devices.entity.ValueType.ACTION).build());

        tempSensor = controllableDeviceRepository.save(ControllableDevice.builder()
                .deviceKey("dev_sensor_001")
                .displayName("Living Room Temp Sensor")
                .deviceType(DeviceType.TEMPERATURE_SENSOR)
                .configurationStatus(ConfigurationStatus.ACTIVE)
                .propertyId(propertyA.getId())
                .roomId(roomA1.getId())
                .build());

        deviceCapabilityRepository.save(DeviceCapability.builder().controllableDevice(tempSensor).capabilityCode(CapabilityCode.READ_TEMPERATURE).valueType(com.casahost.backend.devices.entity.ValueType.NUMERIC).build());
    }

    @Test
    void testPrimaryOwnerBaselineAuthorization() {
        List<OwnerDeviceResponse> devices = deviceAuthorizationService.resolveOwnerDevicesBatch(primaryOwner.getId());

        assertEquals(3, devices.size());

        OwnerDeviceResponse ac = devices.stream().filter(d -> d.getId().equals(acDevice.getId())).findFirst().orElseThrow();
        assertTrue(ac.getCanView());
        assertTrue(ac.getCanControl());
        assertTrue(ac.getAllowedCommands().containsAll(List.of("TURN_ON", "TURN_OFF", "SET_TEMPERATURE")));

        OwnerDeviceResponse lock = devices.stream().filter(d -> d.getId().equals(lockDevice.getId())).findFirst().orElseThrow();
        assertTrue(lock.getCanView());
        assertTrue(lock.getCanControl());
        assertTrue(lock.getAllowedCommands().containsAll(List.of("LOCK", "UNLOCK"))); // PRIMARY OWNER gets UNLOCK baseline

        OwnerDeviceResponse sensor = devices.stream().filter(d -> d.getId().equals(tempSensor.getId())).findFirst().orElseThrow();
        assertTrue(sensor.getCanView());
        assertFalse(sensor.getCanControl()); // Read-only sensor cannot be controlled
        assertTrue(sensor.getAllowedCommands().isEmpty()); // READ_TEMPERATURE is not in allowedCommands
        assertTrue(sensor.getTechnicalCapabilities().contains("READ_TEMPERATURE"));
    }

    @Test
    void testFamilyOwnerBaselineAuthorizationAndUnlockDeny() {
        List<OwnerDeviceResponse> devices = deviceAuthorizationService.resolveOwnerDevicesBatch(familyOwner.getId());

        assertEquals(3, devices.size());

        OwnerDeviceResponse lock = devices.stream().filter(d -> d.getId().equals(lockDevice.getId())).findFirst().orElseThrow();
        assertTrue(lock.getCanView());
        assertTrue(lock.getCanControl());
        assertTrue(lock.getAllowedCommands().contains("LOCK"));
        assertFalse(lock.getAllowedCommands().contains("UNLOCK")); // FAMILY OWNER UNLOCK is DENIED by baseline
    }

    @Test
    void testExplicitUnlockAllowGrantForFamilyOwner() {
        // Admin grants explicit UNLOCK ALLOW for familyOwner
        adminUserDevicePermissionService.upsertUserDevicePermission(familyOwner.getId(), lockDevice.getId(),
                AdminUserDevicePermissionRequest.builder()
                        .viewEffect(PermissionEffect.INHERIT)
                        .controlEffect(PermissionEffect.INHERIT)
                        .commandOverrides(List.of(
                                AdminUserDeviceCommandPermissionRequest.builder()
                                        .capabilityCode("UNLOCK")
                                        .effect(PermissionEffect.ALLOW)
                                        .build()
                        ))
                        .build(), null, "corr-family-grant");

        List<OwnerDeviceResponse> devices = deviceAuthorizationService.resolveOwnerDevicesBatch(familyOwner.getId());
        OwnerDeviceResponse lock = devices.stream().filter(d -> d.getId().equals(lockDevice.getId())).findFirst().orElseThrow();

        assertTrue(lock.getCanControl());
        assertTrue(lock.getAllowedCommands().contains("UNLOCK")); // Explicit ALLOW enables UNLOCK for familyOwner
    }

    @Test
    void testUnsupportedCapabilityValidationOnSaveAndResolution() {
        // AC + UNLOCK override attempt on save should fail with HTTP 422 UNSUPPORTED_CAPABILITY
        CustomException ex1 = assertThrows(CustomException.class, () -> adminUserDevicePermissionService.upsertUserDevicePermission(
                primaryOwner.getId(), acDevice.getId(),
                AdminUserDevicePermissionRequest.builder()
                        .viewEffect(PermissionEffect.ALLOW)
                        .controlEffect(PermissionEffect.ALLOW)
                        .commandOverrides(List.of(
                                AdminUserDeviceCommandPermissionRequest.builder()
                                        .capabilityCode("UNLOCK")
                                        .effect(PermissionEffect.ALLOW)
                                        .build()
                        ))
                        .build(), null, "corr-unsupported"));

        assertEquals(HttpStatus.UNPROCESSABLE_ENTITY, ex1.getStatus());
        assertTrue(ex1.getMessage().contains("not technically supported"));

        // Read capability override attempt on save should fail
        CustomException ex2 = assertThrows(CustomException.class, () -> adminUserDevicePermissionService.upsertUserDevicePermission(
                primaryOwner.getId(), tempSensor.getId(),
                AdminUserDevicePermissionRequest.builder()
                        .viewEffect(PermissionEffect.ALLOW)
                        .controlEffect(PermissionEffect.ALLOW)
                        .commandOverrides(List.of(
                                AdminUserDeviceCommandPermissionRequest.builder()
                                        .capabilityCode("READ_TEMPERATURE")
                                        .effect(PermissionEffect.ALLOW)
                                        .build()
                        ))
                        .build(), null, "corr-read-cap"));

        assertEquals(HttpStatus.UNPROCESSABLE_ENTITY, ex2.getStatus());
        assertTrue(ex2.getMessage().contains("not an actionable control command"));
    }

    @Test
    void testRevocationNeutralizesCommandOverridesAndPreventsResurrection() {
        // 1. Grant UNLOCK ALLOW to familyOwner
        adminUserDevicePermissionService.upsertUserDevicePermission(familyOwner.getId(), lockDevice.getId(),
                AdminUserDevicePermissionRequest.builder()
                        .viewEffect(PermissionEffect.ALLOW)
                        .controlEffect(PermissionEffect.ALLOW)
                        .commandOverrides(List.of(
                                AdminUserDeviceCommandPermissionRequest.builder()
                                        .capabilityCode("UNLOCK")
                                        .effect(PermissionEffect.ALLOW)
                                        .build()
                        ))
                        .build(), null, "corr-resurrect-1");

        // 2. Admin revokes device permission (sets status = REVOKED and resets command overrides to INHERIT)
        adminUserDevicePermissionService.revokeUserDevicePermission(familyOwner.getId(), lockDevice.getId(), "corr-resurrect-2");

        UserDevicePermission permAfterRevoke = userDevicePermissionRepository.findByUserIdAndControllableDeviceId(familyOwner.getId(), lockDevice.getId()).orElseThrow();
        assertEquals(PermissionStatus.REVOKED, permAfterRevoke.getStatus());
        assertEquals(PermissionEffect.INHERIT, permAfterRevoke.getCommandPermissions().get(0).getEffect());

        // 3. Admin reactivates permission without specifying UNLOCK ALLOW grant
        adminUserDevicePermissionService.upsertUserDevicePermission(familyOwner.getId(), lockDevice.getId(),
                AdminUserDevicePermissionRequest.builder()
                        .viewEffect(PermissionEffect.ALLOW)
                        .controlEffect(PermissionEffect.ALLOW)
                        .commandOverrides(List.of()) // No explicit UNLOCK grant
                        .build(), null, "corr-resurrect-3");

        // 4. Verify UNLOCK does NOT resurrect for familyOwner
        List<OwnerDeviceResponse> devices = deviceAuthorizationService.resolveOwnerDevicesBatch(familyOwner.getId());
        OwnerDeviceResponse lock = devices.stream().filter(d -> d.getId().equals(lockDevice.getId())).findFirst().orElseThrow();

        assertFalse(lock.getAllowedCommands().contains("UNLOCK")); // Old explicit UNLOCK ALLOW did NOT resurrect
    }

    @Test
    void testPropertyMembershipRevocationCleansUpDevicePermissions() {
        // 1. Grant explicit permission
        adminUserDevicePermissionService.upsertUserDevicePermission(primaryOwner.getId(), acDevice.getId(),
                AdminUserDevicePermissionRequest.builder()
                        .viewEffect(PermissionEffect.ALLOW)
                        .controlEffect(PermissionEffect.ALLOW)
                        .build(), null, "corr-prop-revoke-1");

        PropertyMembership membership = propertyMembershipRepository.findByUserIdAndPropertyId(primaryOwner.getId(), String.valueOf(propertyA.getId())).orElseThrow();

        // 2. Revoke PropertyMembership
        propertyService.revokePropertyMembership(propertyA.getId(), membership.getId(), "corr-prop-revoke-2");

        // 3. Verify UserDevicePermission status transitioned to REVOKED
        UserDevicePermission perm = userDevicePermissionRepository.findByUserIdAndControllableDeviceId(primaryOwner.getId(), acDevice.getId()).orElseThrow();
        assertEquals(PermissionStatus.REVOKED, perm.getStatus());

        // 4. Verify owner devices list is now empty for primaryOwner
        List<OwnerDeviceResponse> devices = deviceAuthorizationService.resolveOwnerDevicesBatch(primaryOwner.getId());
        assertTrue(devices.isEmpty());
    }

    @Test
    void testTimeValidityWindowSemantics() {
        Instant now = Instant.now();
        Instant validFrom = now.plus(1, ChronoUnit.HOURS); // Future start
        Instant validUntil = now.plus(2, ChronoUnit.HOURS);

        // Explicit view DENY set in future window
        adminUserDevicePermissionService.upsertUserDevicePermission(primaryOwner.getId(), acDevice.getId(),
                AdminUserDevicePermissionRequest.builder()
                        .viewEffect(PermissionEffect.DENY)
                        .controlEffect(PermissionEffect.DENY)
                        .validFrom(validFrom)
                        .validUntil(validUntil)
                        .build(), null, "corr-time-window");

        // Currently outside validity window -> explicit DENY is INAPPLICABLE -> falls back to baseline ALLOW
        List<OwnerDeviceResponse> devices = deviceAuthorizationService.resolveOwnerDevicesBatch(primaryOwner.getId());
        OwnerDeviceResponse ac = devices.stream().filter(d -> d.getId().equals(acDevice.getId())).findFirst().orElseThrow();

        assertTrue(ac.getCanView()); // Baseline view ALLOW applies outside validity window
    }

    @Test
    void testCrossTenantPermissionCreationAndAccessDenied() {
        // User primaryOwner belongs to tenant-test-a, propertyB belongs to tenant-test-b
        ControllableDevice deviceB = controllableDeviceRepository.save(ControllableDevice.builder()
                .deviceKey("dev_b_001")
                .displayName("Property B Device")
                .deviceType(DeviceType.LIGHT)
                .configurationStatus(ConfigurationStatus.ACTIVE)
                .propertyId(propertyB.getId())
                .build());

        // Cross-tenant permission creation attempt should fail with HTTP 403 FORBIDDEN
        CustomException ex = assertThrows(CustomException.class, () -> adminUserDevicePermissionService.upsertUserDevicePermission(
                primaryOwner.getId(), deviceB.getId(),
                AdminUserDevicePermissionRequest.builder()
                        .viewEffect(PermissionEffect.ALLOW)
                        .controlEffect(PermissionEffect.ALLOW)
                        .build(), null, "corr-cross-tenant"));

        assertEquals(HttpStatus.FORBIDDEN, ex.getStatus());

        // Direct detail access returns safe HTTP 404
        assertThrows(CustomException.class, () -> deviceAuthorizationService.resolveOwnerDeviceDetail(primaryOwner.getId(), deviceB.getId()));
    }

    @Test
    void testPermissionSimulationDiagnosticEndpoint() {
        PermissionSimulationResponse response = deviceAuthorizationService.simulatePermission(
                PermissionSimulationRequest.builder()
                        .userId(primaryOwner.getId())
                        .controllableDeviceId(acDevice.getId())
                        .capabilityCode("TURN_ON")
                        .build());

        assertEquals("ALLOW", response.getDecision());
        assertTrue(response.getCanView());
        assertTrue(response.getCanControl());
        assertFalse(response.getDiagnosticTrace().isEmpty());
    }
}
