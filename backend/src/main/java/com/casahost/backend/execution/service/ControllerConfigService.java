package com.casahost.backend.execution.service;

import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.ControllerNode;
import com.casahost.backend.devices.entity.ControllerStatus;
import com.casahost.backend.devices.entity.DeviceCapability;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.ControllerNodeRepository;
import com.casahost.backend.devices.repository.DeviceCapabilityRepository;
import com.casahost.backend.devices.service.MqttService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.execution.dto.ControllerConfigRepublishResponse;
import com.casahost.backend.execution.entity.ControllerAvailability;
import com.casahost.backend.execution.entity.ControllerOperationalState;
import com.casahost.backend.execution.entity.DeviceControllerBinding;
import com.casahost.backend.execution.repository.ControllerOperationalStateRepository;
import com.casahost.backend.execution.repository.DeviceControllerBindingRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.http.HttpStatus;

import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class ControllerConfigService {

    private final ControllerNodeRepository controllerNodeRepository;
    private final ControllableDeviceRepository controllableDeviceRepository;
    private final DeviceCapabilityRepository deviceCapabilityRepository;
    private final DeviceControllerBindingRepository deviceControllerBindingRepository;
    private final ControllerOperationalStateRepository controllerOperationalStateRepository;
    private final MqttService mqttService;
    private final ObjectMapper objectMapper;

    @Transactional
    public void reconcileAndPublishConfig(Long controllerNodeId) {
        ControllerNode node = controllerNodeRepository.findById(controllerNodeId)
                .orElseThrow(() -> new IllegalArgumentException("ControllerNode not found: " + controllerNodeId));

        // Increment configuration version in PostgreSQL
        long newVersion = (node.getConfigurationVersion() == null ? 1L : node.getConfigurationVersion() + 1L);
        node.setConfigurationVersion(newVersion);
        controllerNodeRepository.save(node);

        publishConfigPayload(node);
    }

    public boolean publishConfigPayload(ControllerNode node) {
        try {
            String topic = String.format("casahost/v1/controllers/%s/config", node.getControllerKey());
            Map<String, Object> payloadMap = buildConfigPayloadMap(node);
            String payloadJson = objectMapper.writeValueAsString(payloadMap);

            boolean published = mqttService.publishRetainedMessage(topic, payloadJson);
            if (!published) {
                log.warn("CONFIG publish did not reach MQTT for controller {}", node.getControllerKey());
                return false;
            }
            log.info("Published retained CONFIG v{} for controller {}", node.getConfigurationVersion(), node.getControllerKey());
            return true;
        } catch (Exception e) {
            log.warn("Could not publish MQTT CONFIG for controller {}: {}", node.getControllerKey(), e.getMessage());
            return false;
        }
    }

    /**
     * Republishes the current desired configuration without changing its version.
     * This is intentionally separate from reconcileAndPublishConfig, which creates
     * a new desired configuration version before publishing.
     */
    @Transactional(readOnly = true)
    public ControllerConfigRepublishResponse republishCurrentConfig(Long controllerNodeId) {
        ControllerNode node = controllerNodeRepository.findById(controllerNodeId)
                .orElseThrow(() -> new CustomException("ControllerNode not found: " + controllerNodeId,
                        HttpStatus.NOT_FOUND, "CONTROLLER_NODE_NOT_FOUND"));

        if (node.getStatus() != ControllerStatus.ACTIVE) {
            throw new CustomException("ControllerNode is not active", HttpStatus.UNPROCESSABLE_ENTITY,
                    "CONTROLLER_NODE_INACTIVE");
        }
        if (node.getControllerKey() == null || node.getControllerKey().isBlank()) {
            throw new CustomException("ControllerNode has no controller key", HttpStatus.UNPROCESSABLE_ENTITY,
                    "CONTROLLER_KEY_MISSING");
        }
        if (node.getConfigurationVersion() == null || node.getConfigurationVersion() <= 0) {
            throw new CustomException("ControllerNode has an invalid configuration version",
                    HttpStatus.UNPROCESSABLE_ENTITY, "CONFIGURATION_VERSION_INVALID");
        }

        Map<String, Object> payload = buildConfigPayloadMap(node);
        validateRepublishPayload(node, payload);

        if (!publishConfigPayload(node)) {
            throw new CustomException("MQTT broker is unavailable; configuration was not published",
                    HttpStatus.SERVICE_UNAVAILABLE, "CONFIG_REPUBLISH_FAILED");
        }

        return ControllerConfigRepublishResponse.builder()
                .controllerNodeId(node.getId())
                .controllerKey(node.getControllerKey())
                .configurationVersion(node.getConfigurationVersion())
                .published(true)
                .build();
    }

    /**
     * Republishes the current desired CONFIG for every active controller after
     * the backend MQTT client becomes ready. This deliberately does not change
     * either the desired configuration version or the persisted ACK state.
     */
    @Transactional(readOnly = true)
    public void republishCurrentConfigurations() {
        for (ControllerNode node : controllerNodeRepository.findByStatus(ControllerStatus.ACTIVE)) {
            boolean publishSuccess = publishConfigPayload(node);
            log.info(
                    "MQTT CONFIG republish controllerId={} controllerKey={} configurationVersion={} publishSuccess={}",
                    node.getId(),
                    node.getControllerKey(),
                    node.getConfigurationVersion(),
                    publishSuccess
            );
        }
    }

    private void validateRepublishPayload(ControllerNode node, Map<String, Object> payload) {
        if (!node.getControllerKey().equals(payload.get("controllerKey"))) {
            throw new CustomException("Generated CONFIG controller key does not match ControllerNode",
                    HttpStatus.UNPROCESSABLE_ENTITY, "CONFIG_CONTROLLER_KEY_MISMATCH");
        }
        if (!Objects.equals(node.getConfigurationVersion(), payload.get("configurationVersion"))) {
            throw new CustomException("Generated CONFIG version does not match ControllerNode",
                    HttpStatus.UNPROCESSABLE_ENTITY, "CONFIGURATION_VERSION_MISMATCH");
        }

        Object configuredDevices = payload.get("devices");
        if (!(configuredDevices instanceof List<?> devices) || devices.isEmpty()) {
            throw new CustomException("ControllerNode has no configured devices",
                    HttpStatus.UNPROCESSABLE_ENTITY, "CONFIG_DEVICES_MISSING");
        }

        for (Object configuredDevice : devices) {
            if (!(configuredDevice instanceof Map<?, ?> device)
                    || !(device.get("deviceKey") instanceof String deviceKey)
                    || deviceKey.isBlank()
                    || !(device.get("deviceType") instanceof String deviceType)
                    || deviceType.isBlank()) {
                throw new CustomException("ControllerNode contains an invalid device configuration",
                        HttpStatus.UNPROCESSABLE_ENTITY, "CONFIG_DEVICE_INVALID");
            }
        }
    }

    @Transactional
    public void handleConfigAck(String controllerKey, Long configurationVersion, String status, String errorCode) {
        ControllerNode node = controllerNodeRepository.findByControllerKey(controllerKey).orElse(null);
        if (node == null) {
            log.warn("Received CONFIG_ACK for unknown controllerKey: {}", controllerKey);
            return;
        }

        // CONFIG_ACK and availability are independent MQTT lanes, but they
        // update the same operational row.  Always lock the authoritative row
        // before applying an ACK so a stale entity loaded while an ONLINE or
        // OFFLINE transition is committing cannot overwrite that transition.
        // The non-locking fallback keeps compatibility with focused Mockito
        // tests and with the first observation when no row exists yet.
        ControllerOperationalState state = controllerOperationalStateRepository
                .findByControllerNodeIdForUpdate(node.getId())
                .orElseGet(() -> controllerOperationalStateRepository.findByControllerNodeId(node.getId())
                        .orElseGet(() -> ControllerOperationalState.builder()
                                .controllerNodeId(node.getId())
                                .availabilityStatus(ControllerAvailability.OFFLINE)
                                .build()));

        state.setLastSeenAt(Instant.now());

        if ("APPLIED".equalsIgnoreCase(status)) {
            // Only the currently desired version can establish readiness.
            // Repeated same-version ACKs are valid lifecycle refreshes, while
            // a delayed ACK for an older/newer configuration must not regress
            // the durable applied-version state.
            if (configurationVersion != null
                    && Objects.equals(configurationVersion, node.getConfigurationVersion())) {
                state.setAppliedConfigurationVersion(configurationVersion);
                log.info("Controller {} successfully APPLIED CONFIG v{} (lifecycle refreshed)",
                        controllerKey, configurationVersion);
            } else {
                log.warn("Ignoring CONFIG_ACK APPLIED version {} for controller {} (desired version is {})",
                        configurationVersion, controllerKey, node.getConfigurationVersion());
            }
        } else {
            log.warn("Controller {} FAILED to apply CONFIG v{}. Error: {}", controllerKey, configurationVersion, errorCode);
        }

        controllerOperationalStateRepository.save(state);
    }

    public void decommissionControllerConfig(String controllerKey) {
        String topic = String.format("casahost/v1/controllers/%s/config", controllerKey);
        mqttService.publishRetainedMessage(topic, ""); // Zero-byte payload deletes retained message
        log.info("Decommissioned retained CONFIG for controller {}", controllerKey);
    }

    private Map<String, Object> buildConfigPayloadMap(ControllerNode node) {
        List<ControllableDevice> devices = controllableDeviceRepository.findByControllerNodeId(node.getId());
        List<Long> deviceIds = devices.stream().map(ControllableDevice::getId).collect(Collectors.toList());

        Map<Long, List<DeviceCapability>> capsByDevice = deviceIds.isEmpty() ? Collections.emptyMap() :
                deviceCapabilityRepository.findAllByControllableDeviceIdIn(deviceIds).stream()
                        .collect(Collectors.groupingBy(c -> c.getControllableDevice().getId()));

        Map<Long, DeviceControllerBinding> bindingsByDevice = deviceIds.isEmpty() ? Collections.emptyMap() :
                deviceControllerBindingRepository.findByControllableDeviceIdIn(deviceIds).stream()
                        .collect(Collectors.toMap(DeviceControllerBinding::getControllableDeviceId, b -> b));

        List<Map<String, Object>> deviceConfigs = new ArrayList<>();
        for (ControllableDevice dev : devices) {
            Map<String, Object> devMap = new LinkedHashMap<>();
            devMap.put("deviceKey", dev.getDeviceKey());
            devMap.put("deviceType", dev.getDeviceType().name());

            List<String> capCodes = capsByDevice.getOrDefault(dev.getId(), Collections.emptyList()).stream()
                    .map(c -> c.getCapabilityCode().name())
                    .collect(Collectors.toList());
            devMap.put("capabilities", capCodes);

            DeviceControllerBinding binding = bindingsByDevice.get(dev.getId());
            if (binding != null) {
                Map<String, Object> bindingMap = new LinkedHashMap<>();
                bindingMap.put("bindingType", binding.getBindingType().name());
                try {
                    Object parsedConfig = objectMapper.readValue(binding.getBindingConfig(), Object.class);
                    bindingMap.put("bindingConfig", parsedConfig);
                } catch (Exception e) {
                    bindingMap.put("bindingConfig", Collections.emptyMap());
                }
                devMap.put("binding", bindingMap);
            }

            deviceConfigs.add(devMap);
        }

        Map<String, Object> root = new LinkedHashMap<>();
        root.put("controllerKey", node.getControllerKey());
        root.put("configurationVersion", node.getConfigurationVersion() != null ? node.getConfigurationVersion() : 1L);
        root.put("protocolVersion", "1");
        root.put("devices", deviceConfigs);

        return root;
    }
}
