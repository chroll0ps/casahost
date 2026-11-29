package com.casahost.backend;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.dto.AdminControllerNodeRequest;
import com.casahost.backend.devices.dto.AdminControllerNodeResponse;
import com.casahost.backend.devices.dto.HardwareAssetRequest;
import com.casahost.backend.devices.dto.HardwareAssetResponse;
import com.casahost.backend.devices.entity.ControllerNodeType;
import com.casahost.backend.devices.entity.HardwareAssetStatus;
import com.casahost.backend.devices.entity.HardwareAssetType;
import com.casahost.backend.devices.repository.ControllerNodeRepository;
import com.casahost.backend.devices.repository.HardwareAssetRepository;
import com.casahost.backend.devices.service.ControllerNodeService;
import com.casahost.backend.devices.service.HardwareAssetService;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.tenants.entity.Tenant;
import com.casahost.backend.tenants.repository.TenantRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.data.domain.PageRequest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
class HardwareInventoryIntegrationTest {

    @Autowired private HardwareAssetService hardwareAssetService;
    @Autowired private ControllerNodeService controllerNodeService;
    @Autowired private HardwareAssetRepository hardwareAssetRepository;
    @Autowired private ControllerNodeRepository controllerNodeRepository;
    @Autowired private PropertyRepository propertyRepository;
    @Autowired private TenantRepository tenantRepository;

    private Property property;

    @BeforeEach
    void setUp() {
        String tenantId = "tenant-hardware-test";
        if (!tenantRepository.existsById(tenantId)) {
            tenantRepository.save(Tenant.builder().id(tenantId).code("hardware-test").name("Hardware Test Tenant").build());
        }
        property = propertyRepository.save(Property.builder().name("Hardware Test Villa").address("Test Road").city("Casablanca").country("Morocco").tenantId(tenantId).ownerId(1L).build());
    }

    @Test
    void createsPhysicalAssetAndControlsDuplicateUid() {
        HardwareAssetRequest request = request("RPI-HW-001", HardwareAssetType.RASPBERRY_PI);
        HardwareAssetResponse created = hardwareAssetService.create(request, "hardware-test");
        assertEquals(HardwareAssetStatus.IN_STOCK, created.getStatus());
        assertEquals("RPI-HW-001", created.getHardwareUid());

        CustomException duplicate = assertThrows(CustomException.class, () -> hardwareAssetService.create(request, "hardware-test"));
        assertEquals(HttpStatus.CONFLICT, duplicate.getStatus());
        assertEquals("DUPLICATE_HARDWARE_UID", duplicate.getError());
    }

    @Test
    void physicalProvisioningAssignsAndInstallsAsset() {
        HardwareAssetResponse asset = hardwareAssetService.create(request("RPI-HW-002", HardwareAssetType.RASPBERRY_PI), "hardware-test");
        AdminControllerNodeResponse controller = controllerNodeService.createControllerNode(property.getId(), AdminControllerNodeRequest.builder().name("Physical Controller").controllerType(ControllerNodeType.RASPBERRY_PI).provisioningMode(AdminControllerNodeRequest.ProvisioningMode.PHYSICAL).hardwareAssetId(asset.getId()).build(), "hardware-test");

        assertEquals(asset.getId(), controller.getHardwareAssetId());
        assertNotNull(controller.getHardwareAssignedAt());
        assertEquals(HardwareAssetStatus.INSTALLED, hardwareAssetRepository.findById(asset.getId()).orElseThrow().getStatus());
        assertTrue(hardwareAssetService.available(HardwareAssetType.RASPBERRY_PI).stream().noneMatch(item -> item.getId().equals(asset.getId())));
    }

    @Test
    void simulationDoesNotConsumePhysicalInventory() {
        HardwareAssetResponse asset = hardwareAssetService.create(request("RPI-HW-003", HardwareAssetType.RASPBERRY_PI), "hardware-test");
        AdminControllerNodeResponse controller = controllerNodeService.createControllerNode(property.getId(), AdminControllerNodeRequest.builder().name("Simulation Controller").controllerType(ControllerNodeType.RASPBERRY_PI).provisioningMode(AdminControllerNodeRequest.ProvisioningMode.SIMULATION).build(), "hardware-test");

        assertNull(controller.getHardwareAssetId());
        assertEquals(HardwareAssetStatus.IN_STOCK, hardwareAssetRepository.findById(asset.getId()).orElseThrow().getStatus());
    }

    @Test
    void rejectsDoubleAssignmentAndIncompatibleHardware() {
        HardwareAssetResponse asset = hardwareAssetService.create(request("ESP-HW-004", HardwareAssetType.ESP32), "hardware-test");
        controllerNodeService.createControllerNode(property.getId(), AdminControllerNodeRequest.builder().name("ESP Controller").controllerType(ControllerNodeType.ESP32).provisioningMode(AdminControllerNodeRequest.ProvisioningMode.PHYSICAL).hardwareAssetId(asset.getId()).build(), "hardware-test");

        CustomException duplicate = assertThrows(CustomException.class, () -> controllerNodeService.createControllerNode(property.getId(), AdminControllerNodeRequest.builder().name("Second ESP Controller").controllerType(ControllerNodeType.ESP32).provisioningMode(AdminControllerNodeRequest.ProvisioningMode.PHYSICAL).hardwareAssetId(asset.getId()).build(), "hardware-test"));
        assertEquals(HttpStatus.CONFLICT, duplicate.getStatus());
        assertEquals("HARDWARE_ASSET_NOT_AVAILABLE", duplicate.getError());

        HardwareAssetResponse pi = hardwareAssetService.create(request("RPI-HW-005", HardwareAssetType.RASPBERRY_PI), "hardware-test");
        CustomException incompatible = assertThrows(CustomException.class, () -> controllerNodeService.createControllerNode(property.getId(), AdminControllerNodeRequest.builder().name("Wrong Hardware").controllerType(ControllerNodeType.ESP32).provisioningMode(AdminControllerNodeRequest.ProvisioningMode.PHYSICAL).hardwareAssetId(pi.getId()).build(), "hardware-test"));
        assertEquals(HttpStatus.UNPROCESSABLE_ENTITY, incompatible.getStatus());
        assertEquals("HARDWARE_ASSET_INCOMPATIBLE", incompatible.getError());
    }

    @Test
    void listsUnassignedAssetsWithoutSearchText() {
        hardwareAssetService.create(request("LIST-HW-006", HardwareAssetType.SENSOR_MODULE), "hardware-test");

        var page = hardwareAssetService.search(null, null, null, null, PageRequest.of(0, 8));

        assertTrue(page.getContent().stream().anyMatch(asset -> "LIST-HW-006".equals(asset.getHardwareUid())));
    }

    private HardwareAssetRequest request(String uid, HardwareAssetType type) {
        return HardwareAssetRequest.builder().assetName(uid + " Asset").hardwareType(type).model(type.name()).manufacturer("CASAHOST").hardwareUid(uid).build();
    }
}
