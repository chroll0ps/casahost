package com.casahost.backend.ml.data.service;

import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.ControllerNode;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.ControllerNodeRepository;
import com.casahost.backend.ml.data.DataEnvironmentProvider;
import com.casahost.backend.ml.data.PhysicalSource;
import com.casahost.backend.ml.data.entity.SensorTelemetryHistory;
import com.casahost.backend.ml.data.repository.SensorTelemetryHistoryRepository;
import com.casahost.backend.rules.event.TelemetryCommittedEvent;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

/** Normalizes allow-listed supported telemetry fields without retaining raw MQTT payloads. */
@Slf4j
@Service
@RequiredArgsConstructor
public class SensorTelemetryHistoryService {
    private final SensorTelemetryHistoryRepository historyRepository;
    private final ControllableDeviceRepository deviceRepository;
    private final ControllerNodeRepository controllerNodeRepository;
    private final DataEnvironmentProvider dataEnvironmentProvider;
    private final ObjectMapper objectMapper;

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void append(TelemetryCommittedEvent event) {
        if (event == null || event.deviceId() == null || event.propertyId() == null
                || event.telemetryJson() == null || event.telemetryJson().isBlank()) return;
        ControllableDevice device;
        try {
            device = deviceRepository.findById(event.deviceId()).orElse(null);
        } catch (RuntimeException failure) {
            log.warn("Telemetry history device lookup failed deviceId={} errorType={}",
                    event.deviceId(), failure.getClass().getSimpleName());
            return;
        }
        if (device == null || device.getPropertyId() == null || !event.propertyId().equals(device.getPropertyId())) {
            log.warn("Telemetry history property mismatch deviceId={}", event.deviceId());
            return;
        }
        JsonNode telemetry = extractTelemetry(event.telemetryJson());
        if (telemetry == null) return;
        PhysicalSource source = resolvePhysicalSource(device.getControllerNodeId(), device.getPropertyId());
        Instant observedAt = event.ingestedAt() == null ? Instant.now() : event.ingestedAt();

        // The protocol currently provides no trusted sensor timestamp. The
        // ingestion instant is therefore used for both observed and received
        // times; future protocol versions may add an explicit, validated time.
        Map<String, NormalizedValue> values = new LinkedHashMap<>();
        addNumeric(values, telemetry, "temperature", "READ_TEMPERATURE", "°C", DeviceType.TEMPERATURE_SENSOR, device);
        addNumeric(values, telemetry, "humidity", "READ_HUMIDITY", "%", DeviceType.TEMPERATURE_SENSOR, device);
        addNumeric(values, telemetry, "gasLevelPercent", "READ_GAS", "%", DeviceType.GAS_SENSOR, device);
        addBoolean(values, telemetry, "presence", "READ_PRESENCE", DeviceType.PRESENCE_SENSOR, device);
        addBoolean(values, telemetry, "detected", "READ_PRESENCE", DeviceType.PRESENCE_SENSOR, device);
        addBoolean(values, telemetry, "smoke", "READ_SMOKE", DeviceType.SMOKE_SENSOR, device);

        for (NormalizedValue value : values.values()) {
            if (!hasCapability(device, value.capabilityCode())) continue;
            String fingerprint = DeviceStateHistoryService.fingerprint(
                    event.deviceId() + "|" + value.capabilityCode() + "|" + value.canonicalValue());
            java.util.Optional<SensorTelemetryHistory> latest;
            try {
                latest = historyRepository.findTopByControllableDeviceIdAndCapabilityCodeOrderByObservedAtDesc(
                        device.getId(), value.capabilityCode());
            } catch (RuntimeException failure) {
                log.warn("Telemetry history lookup failed deviceId={} capability={} errorType={}",
                        device.getId(), value.capabilityCode(), failure.getClass().getSimpleName());
                continue;
            }
            if (latest.isPresent() && fingerprint.equals(latest.get().getValueFingerprint())) continue;
            SensorTelemetryHistory row = SensorTelemetryHistory.builder()
                    .propertyId(device.getPropertyId())
                    .roomId(device.getRoomId())
                    .controllableDeviceId(device.getId())
                    .deviceKey(device.getDeviceKey())
                    .capabilityCode(value.capabilityCode())
                    .valueType(value.valueType())
                    .numericValue(value.numericValue())
                    .booleanValue(value.booleanValue())
                    .unit(value.unit())
                    .observedAt(observedAt)
                    .receivedAt(Instant.now())
                    .dataEnvironment(dataEnvironmentProvider.current())
                    .physicalSource(source)
                    .valueFingerprint(fingerprint)
                    .build();
            try {
                historyRepository.saveAndFlush(row);
            } catch (RuntimeException failure) {
                log.warn("Telemetry history append failed deviceId={} capability={} errorType={}",
                        device.getId(), value.capabilityCode(), failure.getClass().getSimpleName());
            }
        }
    }

    private JsonNode extractTelemetry(String json) {
        try {
            JsonNode root = objectMapper.readTree(json);
            if (root == null || !root.isObject()) return null;
            JsonNode nested = root.get("telemetry");
            return nested != null && nested.isObject() ? nested : root;
        } catch (Exception malformed) {
            return null;
        }
    }

    private void addNumeric(Map<String, NormalizedValue> values, JsonNode telemetry, String field,
                            String capability, String unit, DeviceType type, ControllableDevice device) {
        if (device.getDeviceType() != type || telemetry.get(field) == null) return;
        JsonNode node = telemetry.get(field);
        try {
            BigDecimal number = node.isNumber() ? node.decimalValue() : new BigDecimal(node.asText().trim());
            if (number.scale() > 6 || number.precision() > 20) return;
            // Key by canonical capability rather than protocol field.  Some
            // controllers may send both `presence` and `detected`; they are
            // one logical READ_PRESENCE sample, not two history rows.
            values.putIfAbsent(capability, new NormalizedValue(capability, "NUMERIC", number, null, unit, number.stripTrailingZeros().toPlainString()));
        } catch (RuntimeException ignored) {
            // Malformed/unbounded samples are excluded, never coerced into a feature.
        }
    }

    private void addBoolean(Map<String, NormalizedValue> values, JsonNode telemetry, String field,
                            String capability, DeviceType type, ControllableDevice device) {
        if (device.getDeviceType() != type || telemetry.get(field) == null) return;
        JsonNode node = telemetry.get(field);
        if (!node.isBoolean()) return;
        values.putIfAbsent(capability, new NormalizedValue(capability, "BOOLEAN", null, node.booleanValue(), null,
                Boolean.toString(node.booleanValue())));
    }

    private boolean hasCapability(ControllableDevice device, String capability) {
        try {
            CapabilityCode code = CapabilityCode.valueOf(capability);
            return device.getCapabilities() != null && device.getCapabilities().stream()
                    .anyMatch(item -> item != null && item.getCapabilityCode() == code);
        } catch (IllegalArgumentException ignored) {
            return false;
        }
    }

    private PhysicalSource resolvePhysicalSource(Long controllerId, Long propertyId) {
        if (controllerId == null) return PhysicalSource.UNKNOWN;
        try {
            return controllerNodeRepository.findById(controllerId)
                    .filter(node -> java.util.Objects.equals(node.getPropertyId(), propertyId))
                    .map(ControllerNode::getPhysicalSource)
                    .filter(java.util.Objects::nonNull).orElse(PhysicalSource.UNKNOWN);
        } catch (RuntimeException failure) {
            log.warn("Telemetry history controller lookup failed controllerId={} errorType={}",
                    controllerId, failure.getClass().getSimpleName());
            return PhysicalSource.UNKNOWN;
        }
    }

    private record NormalizedValue(String capabilityCode, String valueType, BigDecimal numericValue,
                                   Boolean booleanValue, String unit, String canonicalValue) { }
}
