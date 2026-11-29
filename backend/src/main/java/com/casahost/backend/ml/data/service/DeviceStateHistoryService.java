package com.casahost.backend.ml.data.service;

import com.casahost.backend.devices.entity.ControllerNode;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.repository.ControllerNodeRepository;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.execution.event.DeviceStateCommittedEvent;
import com.casahost.backend.execution.event.DeviceStateProvenance;
import com.casahost.backend.ml.data.DataEnvironmentProvider;
import com.casahost.backend.ml.data.PhysicalSource;
import com.casahost.backend.ml.data.entity.DeviceStateHistory;
import com.casahost.backend.ml.data.repository.DeviceStateHistoryRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;

/** Persists only authoritative, changed device states after the operational transaction commits. */
@Slf4j
@Service
@RequiredArgsConstructor
public class DeviceStateHistoryService {
    private final DeviceStateHistoryRepository historyRepository;
    private final ControllerNodeRepository controllerNodeRepository;
    private final ControllableDeviceRepository deviceRepository;
    private final DataEnvironmentProvider dataEnvironmentProvider;

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void append(DeviceStateCommittedEvent event) {
        if (event == null || !event.stateChanged() || event.propertyId() == null || event.deviceId() == null
                || event.currentStateJson() == null || event.currentStateJson().isBlank()) return;

        ControllableDevice device;
        try {
            device = deviceRepository.findById(event.deviceId()).orElse(null);
        } catch (RuntimeException failure) {
            // History is advisory for ML; a lookup failure must not surface
            // through the already-committed operational state transition.
            log.warn("State history device lookup failed deviceId={} errorType={}",
                    event.deviceId(), failure.getClass().getSimpleName());
            return;
        }
        if (device == null || !event.propertyId().equals(device.getPropertyId())
                || (event.roomId() != null && !java.util.Objects.equals(event.roomId(), device.getRoomId()))) {
            log.warn("State history property/device mismatch deviceId={}", event.deviceId());
            return;
        }
        PhysicalSource source = resolvePhysicalSource(event.controllerId(), event.propertyId());
        DeviceStateProvenance provenance = event.provenance();
        DeviceStateHistory row = DeviceStateHistory.builder()
                .propertyId(event.propertyId())
                .roomId(event.roomId())
                .controllableDeviceId(event.deviceId())
                .deviceKey(event.deviceKey())
                .stateJson(event.currentStateJson())
                .observedAt(event.committedAt() == null ? Instant.now() : event.committedAt())
                .receivedAt(Instant.now())
                .stateRevision(event.stateRevision())
                .requestId(provenance == null ? null : provenance.requestId())
                .deviceCommandId(provenance == null ? null : provenance.deviceCommandId())
                .sceneExecutionId(provenance == null ? null : provenance.sceneExecutionId())
                .originType(provenance == null ? null : provenance.originType())
                .causalChainId(provenance == null ? null : provenance.causalChainId())
                .automationDepth(provenance == null ? null : provenance.automationDepth())
                .originScheduleRunId(provenance == null ? null : provenance.originScheduleRunId())
                .originRuleExecutionId(provenance == null ? null : provenance.originRuleExecutionId())
                .dataEnvironment(dataEnvironmentProvider.current())
                .physicalSource(source)
                .stateFingerprint(fingerprint(event.deviceId() + "|" + event.stateRevision() + "|" + event.currentStateJson()))
                .build();
        try {
            historyRepository.saveAndFlush(row);
        } catch (DataIntegrityViolationException duplicate) {
            // An at-least-once event delivery must not turn a duplicate
            // historical observation into an operational failure.
            log.debug("State history observation already exists deviceId={} revision={}", event.deviceId(), event.stateRevision());
        } catch (RuntimeException failure) {
            // History is advisory for ML; the already-committed operational
            // state remains authoritative when analytics storage is unavailable.
            log.warn("State history append failed deviceId={} errorType={}", event.deviceId(), failure.getClass().getSimpleName());
        }
    }

    private PhysicalSource resolvePhysicalSource(Long controllerId, Long propertyId) {
        if (controllerId == null) return PhysicalSource.UNKNOWN;
        try {
            return controllerNodeRepository.findById(controllerId)
                    .filter(node -> java.util.Objects.equals(node.getPropertyId(), propertyId))
                    .map(ControllerNode::getPhysicalSource)
                    .filter(java.util.Objects::nonNull)
                    .orElse(PhysicalSource.UNKNOWN);
        } catch (RuntimeException failure) {
            log.warn("State history controller lookup failed controllerId={} errorType={}",
                    controllerId, failure.getClass().getSimpleName());
            return PhysicalSource.UNKNOWN;
        }
    }

    static String fingerprint(String input) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder out = new StringBuilder(64);
            for (byte value : digest) out.append(String.format("%02x", value));
            return out.toString();
        } catch (Exception impossible) {
            throw new IllegalStateException("SHA-256 unavailable", impossible);
        }
    }
}
