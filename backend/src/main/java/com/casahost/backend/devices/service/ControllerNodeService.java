package com.casahost.backend.devices.service;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.dto.AdminControllerNodeRequest;
import com.casahost.backend.devices.dto.AdminControllerNodeResponse;
import com.casahost.backend.devices.entity.ControllerNode;
import com.casahost.backend.devices.entity.ControllerStatus;
import com.casahost.backend.devices.repository.ControllerNodeRepository;
import com.casahost.backend.devices.entity.HardwareAsset;
import com.casahost.backend.devices.entity.HardwareAssetStatus;
import com.casahost.backend.ml.data.PhysicalSource;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.rooms.entity.Room;
import com.casahost.backend.rooms.repository.RoomRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class ControllerNodeService {

    private final ControllerNodeRepository controllerNodeRepository;
    private final PropertyRepository propertyRepository;
    private final RoomRepository roomRepository;
    private final SecurityAuditService securityAuditService;
    private final HardwareAssetService hardwareAssetService;

    public String generateControllerKey() {
        return "ctrl_" + UUID.randomUUID().toString().replace("-", "");
    }

    private AdminControllerNodeResponse toResponse(ControllerNode node) {
        if (node == null) return null;
        return AdminControllerNodeResponse.builder()
                .id(node.getId())
                .controllerKey(node.getControllerKey())
                .name(node.getName())
                .controllerType(node.getControllerType())
                .propertyId(node.getPropertyId())
                .roomId(node.getRoomId())
                .boxId(node.getBoxId())
                .hardwareUid(node.getHardwareUid())
                .macAddress(node.getMacAddress())
                .firmwareVersion(node.getFirmwareVersion())
                .status(node.getStatus())
                .provisioningMode(node.getHardwareAsset() == null ? AdminControllerNodeRequest.ProvisioningMode.SIMULATION : AdminControllerNodeRequest.ProvisioningMode.PHYSICAL)
                .hardwareAssetId(node.getHardwareAsset() == null ? null : node.getHardwareAsset().getId())
                .hardwareAssetName(node.getHardwareAsset() == null ? null : node.getHardwareAsset().getAssetName())
                .hardwareAssetUid(node.getHardwareAsset() == null ? null : node.getHardwareAsset().getHardwareUid())
                .hardwareAssetStatus(node.getHardwareAsset() == null ? null : node.getHardwareAsset().getStatus().name())
                .hardwareAssignedAt(node.getHardwareAssignedAt())
                .createdAt(node.getCreatedAt())
                .updatedAt(node.getUpdatedAt())
                .build();
    }

    @Transactional(readOnly = true)
    public List<AdminControllerNodeResponse> getControllerNodesByProperty(Long propertyId) {
        if (!propertyRepository.existsById(propertyId)) {
            throw new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND");
        }
        return controllerNodeRepository.findByPropertyId(propertyId).stream()
                .map(this::toResponse)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public AdminControllerNodeResponse getControllerNodeById(Long propertyId, Long id) {
        ControllerNode node = controllerNodeRepository.findById(id)
                .orElseThrow(() -> new CustomException("ControllerNode not found", HttpStatus.NOT_FOUND, "CONTROLLER_NODE_NOT_FOUND"));
        if (!node.getPropertyId().equals(propertyId)) {
            throw new CustomException("ControllerNode does not belong to target property", HttpStatus.NOT_FOUND, "CONTROLLER_NODE_NOT_FOUND");
        }
        return toResponse(node);
    }

    @Transactional
    public AdminControllerNodeResponse createControllerNode(Long propertyId, AdminControllerNodeRequest request, String correlationId) {
        Property property = propertyRepository.findById(propertyId)
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));

        if (request.getControllerType() == null) {
            throw new CustomException("Controller type is required", HttpStatus.UNPROCESSABLE_ENTITY, "INVALID_CONTROLLER_TYPE");
        }

        if (request.getRoomId() != null) {
            Room room = roomRepository.findById(request.getRoomId())
                    .orElseThrow(() -> new CustomException("Room not found", HttpStatus.NOT_FOUND, "ROOM_NOT_FOUND"));
            if (!room.getPropertyId().equals(propertyId)) {
                throw new CustomException("Room does not belong to target property", HttpStatus.UNPROCESSABLE_ENTITY, "ROOM_PROPERTY_MISMATCH");
            }
        }

        if (request.getBoxId() != null && !request.getBoxId().trim().isEmpty()) {
            controllerNodeRepository.findByBoxId(request.getBoxId()).ifPresent(existing -> {
                throw new CustomException("Controller with boxId already exists", HttpStatus.CONFLICT, "DUPLICATE_BOX_ID");
            });
        }

        ControllerNode node = ControllerNode.builder()
                .controllerKey(generateControllerKey())
                .name(request.getName())
                .controllerType(request.getControllerType())
                .propertyId(propertyId)
                .roomId(request.getRoomId())
                .boxId(request.getBoxId())
                .hardwareUid(request.getHardwareUid())
                .macAddress(request.getMacAddress())
                .firmwareVersion(request.getFirmwareVersion())
                .status(request.getStatus() != null ? request.getStatus() : ControllerStatus.ACTIVE)
                .build();

        applyProvisioning(node, request, correlationId);

        ControllerNode saved = controllerNodeRepository.save(node);

        securityAuditService.recordEvent(
                "CONTROLLER_NODE_CREATED",
                saved.getId(),
                null,
                property.getTenantId(),
                null,
                null,
                correlationId,
                "SUCCESS",
                String.format("Created controller node '%s' (%s) in property %d", saved.getName(), saved.getControllerType(), propertyId)
        );

        return toResponse(saved);
    }

    @Transactional
    public AdminControllerNodeResponse updateControllerNode(Long propertyId, Long id, AdminControllerNodeRequest request, String correlationId) {
        Property property = propertyRepository.findById(propertyId)
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));

        ControllerNode node = controllerNodeRepository.findById(id)
                .orElseThrow(() -> new CustomException("ControllerNode not found", HttpStatus.NOT_FOUND, "CONTROLLER_NODE_NOT_FOUND"));

        if (!node.getPropertyId().equals(propertyId)) {
            throw new CustomException("ControllerNode does not belong to target property", HttpStatus.NOT_FOUND, "CONTROLLER_NODE_NOT_FOUND");
        }

        if (request.getRoomId() != null) {
            Room room = roomRepository.findById(request.getRoomId())
                    .orElseThrow(() -> new CustomException("Room not found", HttpStatus.NOT_FOUND, "ROOM_NOT_FOUND"));
            if (!room.getPropertyId().equals(propertyId)) {
                throw new CustomException("Room does not belong to target property", HttpStatus.UNPROCESSABLE_ENTITY, "ROOM_PROPERTY_MISMATCH");
            }
        }

        node.setName(request.getName());
        if (request.getControllerType() != null) {
            node.setControllerType(request.getControllerType());
            if (node.getHardwareAsset() != null && !node.getHardwareAsset().getHardwareType().isCompatibleWith(request.getControllerType())) {
                throw new CustomException("Attached hardware is not compatible with the requested controller type.", HttpStatus.UNPROCESSABLE_ENTITY, "HARDWARE_ASSET_INCOMPATIBLE");
            }
        }
        node.setRoomId(request.getRoomId());
        node.setHardwareUid(request.getHardwareUid());
        node.setMacAddress(request.getMacAddress());
        node.setFirmwareVersion(request.getFirmwareVersion());
        if (request.getStatus() != null) {
        node.setStatus(request.getStatus());
        }

        if (request.getProvisioningMode() != null) {
            applyProvisioning(node, request, correlationId);
        } else if (request.getHardwareAssetId() != null) {
            applyProvisioning(node, request, correlationId);
        }

        ControllerNode saved = controllerNodeRepository.save(node);

        securityAuditService.recordEvent(
                "CONTROLLER_NODE_UPDATED",
                saved.getId(),
                null,
                property.getTenantId(),
                null,
                null,
                correlationId,
                "SUCCESS",
                String.format("Updated controller node '%s' in property %d", saved.getName(), propertyId)
        );

        return toResponse(saved);
    }

    @Transactional
    public void deleteControllerNode(Long propertyId, Long id, String correlationId) {
        Property property = propertyRepository.findById(propertyId)
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));

        ControllerNode node = controllerNodeRepository.findById(id)
                .orElseThrow(() -> new CustomException("ControllerNode not found", HttpStatus.NOT_FOUND, "CONTROLLER_NODE_NOT_FOUND"));

        if (!node.getPropertyId().equals(propertyId)) {
            throw new CustomException("ControllerNode does not belong to target property", HttpStatus.NOT_FOUND, "CONTROLLER_NODE_NOT_FOUND");
        }

        hardwareAssetService.unassign(node, HardwareAssetStatus.IN_STOCK, correlationId);
        controllerNodeRepository.delete(node);

        securityAuditService.recordEvent(
                "CONTROLLER_NODE_DEACTIVATED",
                id,
                null,
                property.getTenantId(),
                null,
                null,
                correlationId,
                "SUCCESS",
                String.format("Deleted controller node %d from property %d", id, propertyId)
        );
    }

    private void applyProvisioning(ControllerNode node, AdminControllerNodeRequest request, String correlationId) {
        AdminControllerNodeRequest.ProvisioningMode mode = request.getProvisioningMode() == null
                ? (request.getHardwareAssetId() == null ? AdminControllerNodeRequest.ProvisioningMode.SIMULATION : AdminControllerNodeRequest.ProvisioningMode.PHYSICAL)
                : request.getProvisioningMode();
        if (mode == AdminControllerNodeRequest.ProvisioningMode.SIMULATION) {
            if (request.getHardwareAssetId() != null) {
                throw new CustomException("Simulation controllers cannot consume physical inventory.", HttpStatus.UNPROCESSABLE_ENTITY, "SIMULATION_HARDWARE_ASSET_FORBIDDEN");
            }
            hardwareAssetService.unassign(node, HardwareAssetStatus.IN_STOCK, correlationId);
            node.setHardwareAsset(null);
            node.setHardwareAssignedAt(null);
            node.setPhysicalSource(PhysicalSource.SIMULATOR);
            return;
        }
        if (request.getHardwareAssetId() == null) {
            throw new CustomException("A physical hardware asset is required for physical provisioning.", HttpStatus.UNPROCESSABLE_ENTITY, "HARDWARE_ASSET_REQUIRED");
        }
        if (node.getHardwareAsset() != null && node.getHardwareAsset().getId().equals(request.getHardwareAssetId())) {
            node.setPhysicalSource(PhysicalSource.REAL_CONTROLLER);
            return;
        }
        hardwareAssetService.unassign(node, HardwareAssetStatus.IN_STOCK, correlationId);
        HardwareAsset asset = hardwareAssetService.requireAvailableCompatible(request.getHardwareAssetId(), node.getControllerType());
        hardwareAssetService.assign(asset, node, correlationId);
        node.setPhysicalSource(PhysicalSource.REAL_CONTROLLER);
    }
}
