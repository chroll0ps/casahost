package com.casahost.backend.devices.service;

import com.casahost.backend.alerts.entity.Alert;
import com.casahost.backend.alerts.repository.AlertRepository;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.dto.DeviceRequest;
import com.casahost.backend.devices.dto.DeviceResponse;
import com.casahost.backend.devices.entity.Device;
import com.casahost.backend.devices.repository.DeviceRepository;
import com.casahost.backend.events.entity.Event;
import com.casahost.backend.events.repository.EventRepository;
import com.casahost.backend.housing.repository.HousingRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class DeviceService {

    private final DeviceRepository deviceRepository;
    private final HousingRepository housingRepository;
    private final MqttService mqttService;
    private final EventRepository eventRepository;
    private final AlertRepository alertRepository;

    private DeviceResponse toResponse(Device device) {
        if (device == null) return null;
        return DeviceResponse.builder()
                .id(device.getId())
                .name(device.getName())
                .type(device.getType())
                .status(device.getStatus())
                .lastSignal(device.getLastSignal())
                .housingId(device.getHousingId())
                .roomId(device.getRoomId())
                .boxId(device.getBoxId())
                .createdAt(device.getCreatedAt())
                .updatedAt(device.getUpdatedAt())
                .build();
    }

    private String getCurrentUserEmail() {
        Object principal = SecurityContextHolder.getContext().getAuthentication().getPrincipal();
        return principal != null ? principal.toString() : "SYSTEM";
    }

    @Transactional(readOnly = true)
    public List<DeviceResponse> getAllDevices() {
        return deviceRepository.findAll().stream()
                .map(this::toResponse)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public List<DeviceResponse> getDevicesByHousingId(Long housingId) {
        return deviceRepository.findByHousingId(housingId).stream()
                .map(this::toResponse)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public List<DeviceResponse> getDevicesByRoomId(Long roomId) {
        return deviceRepository.findByRoomId(roomId).stream()
                .map(this::toResponse)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public DeviceResponse getDeviceById(Long id) {
        Device device = deviceRepository.findById(id)
                .orElseThrow(() -> new CustomException("Device not found", HttpStatus.NOT_FOUND, "DEVICE_NOT_FOUND"));
        return toResponse(device);
    }

    @Transactional
    public DeviceResponse createDevice(DeviceRequest request) {
        if (!housingRepository.existsById(request.getHousingId())) {
            throw new CustomException("Housing not found", HttpStatus.NOT_FOUND, "HOUSING_NOT_FOUND");
        }

        Device device = Device.builder()
                .name(request.getName())
                .type(request.getType().toUpperCase())
                .status(request.getStatus() != null ? request.getStatus() : "OFF")
                .lastSignal(LocalDateTime.now())
                .housingId(request.getHousingId())
                .roomId(request.getRoomId())
                .boxId(request.getBoxId())
                .build();

        Device saved = deviceRepository.save(device);

        // Publish to MQTT
        mqttService.publishDeviceStatus(saved.getHousingId(), saved.getId(), saved.getStatus());

        // Log creation event
        eventRepository.save(Event.builder()
                .type("STATUS_CHANGE")
                .source("SYSTEM")
                .description(String.format("New device '%s' of type '%s' created with status '%s'", saved.getName(), saved.getType(), saved.getStatus()))
                .severity("INFO")
                .housingId(saved.getHousingId())
                .deviceId(saved.getId())
                .build());

        return toResponse(saved);
    }

    @Transactional
    public DeviceResponse updateDevice(Long id, DeviceRequest request) {
        Device device = deviceRepository.findById(id)
                .orElseThrow(() -> new CustomException("Device not found", HttpStatus.NOT_FOUND, "DEVICE_NOT_FOUND"));

        device.setName(request.getName());
        device.setType(request.getType().toUpperCase());
        if (request.getStatus() != null) {
            device.setStatus(request.getStatus());
        }
        if (request.getRoomId() != null) {
            device.setRoomId(request.getRoomId());
        }
        if (request.getBoxId() != null) {
            device.setBoxId(request.getBoxId());
        }
        device.setLastSignal(LocalDateTime.now());

        Device saved = deviceRepository.save(device);
        
        // Publish to MQTT
        mqttService.publishDeviceStatus(saved.getHousingId(), saved.getId(), saved.getStatus());

        return toResponse(saved);
    }

    @Transactional
    public DeviceResponse executeCommand(Long id, String command) {
        throw new CustomException("Operational device command execution is disabled in Phase 25D and deferred to Phase 25F", HttpStatus.UNPROCESSABLE_ENTITY, "COMMAND_EXECUTION_DISABLED");
    }

    private void checkAutomaticAlerts(Device device, String command) {
        if ("SENSOR".equals(device.getType()) || "TEMPERATURE".equals(device.getType())) {
            try {
                double val = Double.parseDouble(device.getStatus());
                if (val > 40.0) { // High temperature warning
                    alertRepository.save(Alert.builder()
                            .level("CRITICAL")
                            .category("TEMPERATURE")
                            .message(String.format("High temperature alert: %s detected %.1f°C", device.getName(), val))
                            .status("ACTIVE")
                            .housingId(device.getHousingId())
                            .deviceId(device.getId())
                            .build());
                }
            } catch (NumberFormatException e) {
                // Not a numeric status, ignore
            }
        } else if ("FIRE".equals(device.getType()) && "ACTIVE".equals(device.getStatus())) {
            alertRepository.save(Alert.builder()
                    .level("CRITICAL")
                    .category("FIRE")
                    .message(String.format("Smoke/Fire detected by device: %s!", device.getName()))
                    .status("ACTIVE")
                    .housingId(device.getHousingId())
                    .deviceId(device.getId())
                    .build());
        }
    }

    @Transactional
    public void deleteDevice(Long id) {
        Device device = deviceRepository.findById(id)
                .orElseThrow(() -> new CustomException("Device not found", HttpStatus.NOT_FOUND, "DEVICE_NOT_FOUND"));
        deviceRepository.delete(device);
    }
}
