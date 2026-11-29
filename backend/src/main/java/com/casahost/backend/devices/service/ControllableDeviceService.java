package com.casahost.backend.devices.service;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.dto.AdminControllableDeviceRequest;
import com.casahost.backend.devices.dto.AdminControllableDeviceResponse;
import com.casahost.backend.devices.dto.AdminDeviceCapabilityDto;
import com.casahost.backend.devices.entity.*;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.ControllerNodeRepository;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.rooms.entity.Room;
import com.casahost.backend.rooms.repository.RoomRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

import com.casahost.backend.execution.service.ControllerConfigService;
import com.casahost.backend.execution.service.DeviceExecutionService;

@Service
@RequiredArgsConstructor
public class ControllableDeviceService {

    private final ControllableDeviceRepository controllableDeviceRepository;
    private final ControllerNodeRepository controllerNodeRepository;
    private final PropertyRepository propertyRepository;
    private final RoomRepository roomRepository;
    private final DeviceCapabilityValidationService validationService;
    private final SecurityAuditService securityAuditService;
    private final ControllerConfigService controllerConfigService;
    private final DeviceExecutionService deviceExecutionService;
    private final com.casahost.backend.execution.repository.DeviceControllerBindingRepository deviceControllerBindingRepository;

    public String generateDeviceKey() {
        return "dev_" + UUID.randomUUID().toString().replace("-", "");
    }

    private AdminDeviceCapabilityDto toCapabilityDto(DeviceCapability capability) {
        return AdminDeviceCapabilityDto.builder()
                .id(capability.getId())
                .capabilityCode(capability.getCapabilityCode())
                .valueType(capability.getValueType())
                .minValue(capability.getMinValue())
                .maxValue(capability.getMaxValue())
                .unit(capability.getUnit())
                .allowedValuesJson(capability.getAllowedValuesJson())
                .build();
    }

    private AdminControllableDeviceResponse toResponse(ControllableDevice device) {
        List<AdminDeviceCapabilityDto> caps = device.getCapabilities() != null ?
                device.getCapabilities().stream().map(this::toCapabilityDto).collect(Collectors.toList()) :
                new ArrayList<>();

        var bindingOpt = deviceControllerBindingRepository.findByControllableDeviceId(device.getId());
        String bindingType = bindingOpt.map(b -> b.getBindingType().name()).orElse(null);
        String bindingConfig = bindingOpt.map(b -> b.getBindingConfig()).orElse(null);

        return AdminControllableDeviceResponse.builder()
                .id(device.getId())
                .deviceKey(device.getDeviceKey())
                .displayName(device.getDisplayName())
                .deviceType(device.getDeviceType())
                .configurationStatus(device.getConfigurationStatus())
                .propertyId(device.getPropertyId())
                .roomId(device.getRoomId())
                .controllerNodeId(device.getControllerNodeId())
                .bindingType(bindingType)
                .bindingConfig(bindingConfig)
                .capabilities(caps)
                .createdAt(device.getCreatedAt())
                .updatedAt(device.getUpdatedAt())
                .build();
    }

    @Transactional(readOnly = true)
    public List<AdminControllableDeviceResponse> getAllDevices() {
        return controllableDeviceRepository.findAll().stream()
                .map(this::toResponse)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public List<AdminControllableDeviceResponse> getDevicesByProperty(Long propertyId) {
        if (!propertyRepository.existsById(propertyId)) {
            throw new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND");
        }
        return controllableDeviceRepository.findByPropertyId(propertyId).stream()
                .map(this::toResponse)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public List<AdminControllableDeviceResponse> getDevicesByRoom(Long propertyId, Long roomId) {
        if (!propertyRepository.existsById(propertyId)) {
            throw new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND");
        }
        Room room = roomRepository.findById(roomId)
                .orElseThrow(() -> new CustomException("Room not found", HttpStatus.NOT_FOUND, "ROOM_NOT_FOUND"));
        if (!room.getPropertyId().equals(propertyId)) {
            throw new CustomException("Room does not belong to target property", HttpStatus.UNPROCESSABLE_ENTITY, "ROOM_PROPERTY_MISMATCH");
        }
        return controllableDeviceRepository.findByPropertyIdAndRoomId(propertyId, roomId).stream()
                .map(this::toResponse)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public AdminControllableDeviceResponse getDeviceById(Long propertyId, Long deviceId) {
        ControllableDevice device = controllableDeviceRepository.findById(deviceId)
                .orElseThrow(() -> new CustomException("Device not found", HttpStatus.NOT_FOUND, "DEVICE_NOT_FOUND"));
        if (!device.getPropertyId().equals(propertyId)) {
            throw new CustomException("Device does not belong to target property", HttpStatus.NOT_FOUND, "DEVICE_NOT_FOUND");
        }
        return toResponse(device);
    }

    @Transactional
    public AdminControllableDeviceResponse createDevice(Long propertyId, AdminControllableDeviceRequest request, String correlationId) {
        Property property = propertyRepository.findById(propertyId)
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));

        // Validate Room
        if (request.getRoomId() != null) {
            Room room = roomRepository.findById(request.getRoomId())
                    .orElseThrow(() -> new CustomException("Room not found", HttpStatus.NOT_FOUND, "ROOM_NOT_FOUND"));
            if (!room.getPropertyId().equals(propertyId)) {
                throw new CustomException("Room does not belong to target property", HttpStatus.UNPROCESSABLE_ENTITY, "ROOM_PROPERTY_MISMATCH");
            }
        }
        validationService.validateRoomRequired(request.getDeviceType(), request.getRoomId());

        // Validate ControllerNode
        if (request.getControllerNodeId() != null) {
            ControllerNode node = controllerNodeRepository.findById(request.getControllerNodeId())
                    .orElseThrow(() -> new CustomException("ControllerNode not found", HttpStatus.NOT_FOUND, "CONTROLLER_NODE_NOT_FOUND"));
            if (!node.getPropertyId().equals(propertyId)) {
                throw new CustomException("ControllerNode does not belong to target property", HttpStatus.UNPROCESSABLE_ENTITY, "CONTROLLER_PROPERTY_MISMATCH");
            }
        }

        ControllableDevice device = ControllableDevice.builder()
                .deviceKey(generateDeviceKey())
                .displayName(request.getDisplayName())
                .deviceType(request.getDeviceType())
                .configurationStatus(request.getConfigurationStatus() != null ? request.getConfigurationStatus() : ConfigurationStatus.ACTIVE)
                .propertyId(propertyId)
                .roomId(request.getRoomId())
                .controllerNodeId(request.getControllerNodeId())
                .capabilities(new ArrayList<>())
                .build();

        // Process Capabilities
        if (request.getCapabilities() != null) {
            for (AdminDeviceCapabilityDto capDto : request.getCapabilities()) {
                validationService.validateCapabilityForDeviceType(request.getDeviceType(), capDto.getCapabilityCode());
                validationService.validateCapabilityMetadata(capDto.getCapabilityCode(), capDto.getValueType(), capDto.getMinValue(), capDto.getMaxValue(), capDto.getAllowedValuesJson());

                DeviceCapability cap = DeviceCapability.builder()
                        .controllableDevice(device)
                        .capabilityCode(capDto.getCapabilityCode())
                        .valueType(capDto.getValueType() != null ? capDto.getValueType() : ValueType.ACTION)
                        .minValue(capDto.getMinValue())
                        .maxValue(capDto.getMaxValue())
                        .unit(capDto.getUnit())
                        .allowedValuesJson(capDto.getAllowedValuesJson())
                        .build();

                device.getCapabilities().add(cap);
            }
        }

        ControllableDevice saved = controllableDeviceRepository.save(device);

        if (saved.getControllerNodeId() != null) {
            controllerConfigService.reconcileAndPublishConfig(saved.getControllerNodeId());
        }

        securityAuditService.recordEvent(
                "CONTROLLABLE_DEVICE_CREATED",
                saved.getId(),
                null,
                property.getTenantId(),
                null,
                null,
                correlationId,
                "SUCCESS",
                String.format("Created device '%s' (%s) in property %d", saved.getDisplayName(), saved.getDeviceType(), propertyId)
        );

        return toResponse(saved);
    }

    @Transactional
    public AdminControllableDeviceResponse updateDevice(Long propertyId, Long deviceId, AdminControllableDeviceRequest request, String correlationId) {
        Property property = propertyRepository.findById(propertyId)
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));

        ControllableDevice device = controllableDeviceRepository.findById(deviceId)
                .orElseThrow(() -> new CustomException("Device not found", HttpStatus.NOT_FOUND, "DEVICE_NOT_FOUND"));

        if (!device.getPropertyId().equals(propertyId)) {
            throw new CustomException("Device does not belong to target property", HttpStatus.NOT_FOUND, "DEVICE_NOT_FOUND");
        }

        Long oldControllerId = device.getControllerNodeId();
        Long newControllerId = request.getControllerNodeId();
        boolean rebind = oldControllerId != null && !oldControllerId.equals(newControllerId);

        if (request.getRoomId() != null) {
            Room room = roomRepository.findById(request.getRoomId())
                    .orElseThrow(() -> new CustomException("Room not found", HttpStatus.NOT_FOUND, "ROOM_NOT_FOUND"));
            if (!room.getPropertyId().equals(propertyId)) {
                throw new CustomException("Room does not belong to target property", HttpStatus.UNPROCESSABLE_ENTITY, "ROOM_PROPERTY_MISMATCH");
            }
        }
        validationService.validateRoomRequired(request.getDeviceType(), request.getRoomId());

        if (request.getControllerNodeId() != null) {
            ControllerNode node = controllerNodeRepository.findById(request.getControllerNodeId())
                    .orElseThrow(() -> new CustomException("ControllerNode not found", HttpStatus.NOT_FOUND, "CONTROLLER_NODE_NOT_FOUND"));
            if (!node.getPropertyId().equals(propertyId)) {
                throw new CustomException("ControllerNode does not belong to target property", HttpStatus.UNPROCESSABLE_ENTITY, "CONTROLLER_PROPERTY_MISMATCH");
            }
        }

        device.setDisplayName(request.getDisplayName());
        device.setDeviceType(request.getDeviceType());
        if (request.getConfigurationStatus() != null) {
            device.setConfigurationStatus(request.getConfigurationStatus());
        }
        device.setRoomId(request.getRoomId());
        device.setControllerNodeId(request.getControllerNodeId());

        // Update Capabilities
        device.getCapabilities().clear();
        if (request.getCapabilities() != null) {
            for (AdminDeviceCapabilityDto capDto : request.getCapabilities()) {
                validationService.validateCapabilityForDeviceType(request.getDeviceType(), capDto.getCapabilityCode());
                validationService.validateCapabilityMetadata(capDto.getCapabilityCode(), capDto.getValueType(), capDto.getMinValue(), capDto.getMaxValue(), capDto.getAllowedValuesJson());

                DeviceCapability cap = DeviceCapability.builder()
                        .controllableDevice(device)
                        .capabilityCode(capDto.getCapabilityCode())
                        .valueType(capDto.getValueType() != null ? capDto.getValueType() : ValueType.ACTION)
                        .minValue(capDto.getMinValue())
                        .maxValue(capDto.getMaxValue())
                        .unit(capDto.getUnit())
                        .allowedValuesJson(capDto.getAllowedValuesJson())
                        .build();

                device.getCapabilities().add(cap);
            }
        }

        ControllableDevice saved = controllableDeviceRepository.save(device);

        if (rebind) {
            deviceExecutionService.resetDeviceConfirmedStateOnRebind(saved.getId());
            controllerConfigService.reconcileAndPublishConfig(oldControllerId);
        }
        if (newControllerId != null) {
            controllerConfigService.reconcileAndPublishConfig(newControllerId);
        }

        securityAuditService.recordEvent(
                "CONTROLLABLE_DEVICE_UPDATED",
                saved.getId(),
                null,
                property.getTenantId(),
                null,
                null,
                correlationId,
                "SUCCESS",
                String.format("Updated device '%s' in property %d", saved.getDisplayName(), propertyId)
        );

        return toResponse(saved);
    }

    @Transactional
    public void deleteDevice(Long propertyId, Long deviceId, String correlationId) {
        Property property = propertyRepository.findById(propertyId)
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));

        ControllableDevice device = controllableDeviceRepository.findById(deviceId)
                .orElseThrow(() -> new CustomException("Device not found", HttpStatus.NOT_FOUND, "DEVICE_NOT_FOUND"));

        if (!device.getPropertyId().equals(propertyId)) {
            throw new CustomException("Device does not belong to target property", HttpStatus.NOT_FOUND, "DEVICE_NOT_FOUND");
        }

        Long controllerId = device.getControllerNodeId();
        controllableDeviceRepository.delete(device);

        if (controllerId != null) {
            controllerConfigService.reconcileAndPublishConfig(controllerId);
        }

        securityAuditService.recordEvent(
                "CONTROLLABLE_DEVICE_DEACTIVATED",
                deviceId,
                null,
                property.getTenantId(),
                null,
                null,
                correlationId,
                "SUCCESS",
                String.format("Deleted device %d from property %d", deviceId, propertyId)
        );
    }
}
