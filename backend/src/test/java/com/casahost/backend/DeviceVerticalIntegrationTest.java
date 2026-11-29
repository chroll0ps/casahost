package com.casahost.backend;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.dto.*;
import com.casahost.backend.devices.entity.*;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.ControllerNodeRepository;
import com.casahost.backend.devices.service.ControllableDeviceService;
import com.casahost.backend.devices.service.ControllerNodeService;
import com.casahost.backend.devices.service.DeviceService;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.rooms.dto.AdminRoomRequest;
import com.casahost.backend.rooms.dto.AdminRoomResponse;
import com.casahost.backend.rooms.entity.RoomType;
import com.casahost.backend.rooms.service.RoomService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.util.Arrays;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
public class DeviceVerticalIntegrationTest {

    @Autowired
    private ControllableDeviceService controllableDeviceService;

    @Autowired
    private ControllerNodeService controllerNodeService;

    @Autowired
    private DeviceService deviceService;

    @Autowired
    private RoomService roomService;

    @Autowired
    private PropertyRepository propertyRepository;

    @Autowired
    private com.casahost.backend.tenants.repository.TenantRepository tenantRepository;

    @Autowired
    private ControllableDeviceRepository controllableDeviceRepository;

    @Autowired
    private ControllerNodeRepository controllerNodeRepository;

    private Property propertyA;
    private Property propertyB;
    private AdminRoomResponse roomA1;
    private AdminRoomResponse roomB1;

    @BeforeEach
    void setUp() {
        if (!tenantRepository.existsById("tenant-test-a")) {
            tenantRepository.save(com.casahost.backend.tenants.entity.Tenant.builder()
                    .id("tenant-test-a")
                    .code("test-a")
                    .name("Test Tenant A")
                    .build());
        }

        if (!tenantRepository.existsById("tenant-test-b")) {
            tenantRepository.save(com.casahost.backend.tenants.entity.Tenant.builder()
                    .id("tenant-test-b")
                    .code("test-b")
                    .name("Test Tenant B")
                    .build());
        }

        propertyA = propertyRepository.save(Property.builder()
                .name("Villa Oceanic Test")
                .address("Coastal Road 1")
                .city("Casablanca")
                .country("Morocco")
                .tenantId("tenant-test-a")
                .ownerId(101L)
                .build());

        propertyB = propertyRepository.save(Property.builder()
                .name("Atlas Penthouse Test")
                .address("High Atlas Way")
                .city("Marrakech")
                .country("Morocco")
                .tenantId("tenant-test-b")
                .ownerId(102L)
                .build());

        roomA1 = roomService.createRoomAdmin(propertyA.getId(), AdminRoomRequest.builder()
                .name("Master Bedroom")
                .type(RoomType.BEDROOM)
                .build(), "corr-1");

        roomB1 = roomService.createRoomAdmin(propertyB.getId(), AdminRoomRequest.builder()
                .name("Living Room B")
                .type(RoomType.LIVING_ROOM)
                .build(), "corr-2");
    }

    @Test
    @DisplayName("Create logical ControllableDevice with valid capabilities")
    void testCreateControllableDeviceAndCapabilities() {
        AdminControllableDeviceRequest req = AdminControllableDeviceRequest.builder()
                .displayName("Main Ceiling Light")
                .deviceType(DeviceType.LIGHT)
                .roomId(roomA1.getId())
                .configurationStatus(ConfigurationStatus.ACTIVE)
                .capabilities(Arrays.asList(
                        AdminDeviceCapabilityDto.builder().capabilityCode(CapabilityCode.TURN_ON).valueType(ValueType.ACTION).build(),
                        AdminDeviceCapabilityDto.builder().capabilityCode(CapabilityCode.TURN_OFF).valueType(ValueType.ACTION).build()
                ))
                .build();

        AdminControllableDeviceResponse created = controllableDeviceService.createDevice(propertyA.getId(), req, "corr-test");

        assertNotNull(created.getId());
        assertTrue(created.getDeviceKey().startsWith("dev_"));
        assertEquals("Main Ceiling Light", created.getDisplayName());
        assertEquals(DeviceType.LIGHT, created.getDeviceType());
        assertEquals(2, created.getCapabilities().size());

        List<AdminControllableDeviceResponse> devices = controllableDeviceService.getDevicesByProperty(propertyA.getId());
        assertTrue(devices.stream().anyMatch(d -> d.getId().equals(created.getId())));
    }

    @Test
    @DisplayName("Reject unsupported capabilities for DeviceType")
    void testUnsupportedCapabilityRejection() {
        // AIR_CONDITIONER + UNLOCK should fail
        AdminControllableDeviceRequest acReq = AdminControllableDeviceRequest.builder()
                .displayName("Salon AC")
                .deviceType(DeviceType.AIR_CONDITIONER)
                .roomId(roomA1.getId())
                .capabilities(List.of(
                        AdminDeviceCapabilityDto.builder().capabilityCode(CapabilityCode.UNLOCK).valueType(ValueType.ACTION).build()
                ))
                .build();

        CustomException ex1 = assertThrows(CustomException.class, () -> controllableDeviceService.createDevice(propertyA.getId(), acReq, "corr-test"));
        assertEquals("UNSUPPORTED_CAPABILITY", ex1.getError());
        assertEquals(HttpStatus.UNPROCESSABLE_ENTITY, ex1.getStatus());

        // SMOKE_SENSOR + TURN_ON should fail
        AdminControllableDeviceRequest smokeReq = AdminControllableDeviceRequest.builder()
                .displayName("Kitchen Smoke Alarm")
                .deviceType(DeviceType.SMOKE_SENSOR)
                .roomId(roomA1.getId())
                .capabilities(List.of(
                        AdminDeviceCapabilityDto.builder().capabilityCode(CapabilityCode.TURN_ON).valueType(ValueType.ACTION).build()
                ))
                .build();

        CustomException ex2 = assertThrows(CustomException.class, () -> controllableDeviceService.createDevice(propertyA.getId(), smokeReq, "corr-test"));
        assertEquals("UNSUPPORTED_CAPABILITY", ex2.getError());
    }

    @Test
    @DisplayName("Deny room from another property (ROOM_PROPERTY_MISMATCH)")
    void testCrossPropertyRoomMismatchDenial() {
        AdminControllableDeviceRequest req = AdminControllableDeviceRequest.builder()
                .displayName("Misplaced Light")
                .deviceType(DeviceType.LIGHT)
                .roomId(roomB1.getId()) // roomB1 belongs to propertyB
                .build();

        CustomException ex = assertThrows(CustomException.class, () -> controllableDeviceService.createDevice(propertyA.getId(), req, "corr-test"));
        assertEquals("ROOM_PROPERTY_MISMATCH", ex.getError());
    }

    @Test
    @DisplayName("Create ControllerNode and enforce property consistency")
    void testControllerNodeCreationAndBinding() {
        // Create Property-level ESP32 Controller
        AdminControllerNodeRequest nodeReq = AdminControllerNodeRequest.builder()
                .name("Villa Gateway ESP32")
                .controllerType(ControllerNodeType.ESP32)
                .boxId("BOX_TEST_GATEWAY")
                .build();

        AdminControllerNodeResponse node = controllerNodeService.createControllerNode(propertyA.getId(), nodeReq, "corr-test");
        assertNotNull(node.getId());
        assertTrue(node.getControllerKey().startsWith("ctrl_"));
        assertNull(node.getRoomId()); // Property-level

        // Create Device bound to this controller
        AdminControllableDeviceRequest devReq = AdminControllableDeviceRequest.builder()
                .displayName("Front Gate Lock")
                .deviceType(DeviceType.DOOR_LOCK)
                .roomId(roomA1.getId())
                .controllerNodeId(node.getId())
                .capabilities(List.of(
                        AdminDeviceCapabilityDto.builder().capabilityCode(CapabilityCode.LOCK).valueType(ValueType.ACTION).build()
                ))
                .build();

        AdminControllableDeviceResponse dev = controllableDeviceService.createDevice(propertyA.getId(), devReq, "corr-test");
        assertEquals(node.getId(), dev.getControllerNodeId());
    }

    @Test
    @DisplayName("Block room deletion when devices or controller nodes exist (HTTP 409)")
    void testRoomDeletionSafetyCheck() {
        AdminControllableDeviceRequest devReq = AdminControllableDeviceRequest.builder()
                .displayName("Bedroom AC")
                .deviceType(DeviceType.AIR_CONDITIONER)
                .roomId(roomA1.getId())
                .capabilities(List.of(
                        AdminDeviceCapabilityDto.builder().capabilityCode(CapabilityCode.TURN_ON).valueType(ValueType.ACTION).build()
                ))
                .build();

        controllableDeviceService.createDevice(propertyA.getId(), devReq, "corr-test");

        CustomException ex = assertThrows(CustomException.class, () -> roomService.deleteRoomAdmin(propertyA.getId(), roomA1.getId(), "corr-test"));
        assertEquals(HttpStatus.CONFLICT, ex.getStatus());
        assertEquals("ROOM_REFERENCED_BY_DEVICES", ex.getError());
    }

    @Test
    @DisplayName("Neutralize legacy operational command execution in Phase 25D")
    void testLegacyCommandNeutralization() {
        CustomException ex = assertThrows(CustomException.class, () -> deviceService.executeCommand(1L, "TURN_ON"));
        assertEquals("COMMAND_EXECUTION_DISABLED", ex.getError());
        assertEquals(HttpStatus.UNPROCESSABLE_ENTITY, ex.getStatus());
    }
}
