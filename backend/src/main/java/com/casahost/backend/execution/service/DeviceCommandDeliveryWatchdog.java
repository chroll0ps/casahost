package com.casahost.backend.execution.service;

import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.ControllerNode;
import com.casahost.backend.devices.entity.ControllerStatus;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.ControllerNodeRepository;
import com.casahost.backend.devices.service.MqttService;
import com.casahost.backend.execution.entity.CommandStatus;
import com.casahost.backend.execution.entity.ControllerAvailability;
import com.casahost.backend.execution.entity.ControllerOperationalState;
import com.casahost.backend.execution.entity.DeviceCommand;
import com.casahost.backend.execution.repository.ControllerOperationalStateRepository;
import com.casahost.backend.execution.repository.DeviceCommandRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Bounded application-level delivery retry for a command that was accepted by
 * the backend and published, but for which no terminal ACK has arrived yet.
 *
 * <p>MQTT QoS 1 protects broker delivery, not the application ACK contract.
 * The watchdog tracks only commands published by this process; it does not
 * poll the entire device_commands table. PostgreSQL is consulted once a
 * tracked command reaches its ACK deadline, and the controller's requestId
 * cache makes a retry idempotent.</p>
 */
@Slf4j
@Service
public class DeviceCommandDeliveryWatchdog {

    static final long ACK_DEADLINE_MS = 1_500L;
    static final long RETRY_BACKOFF_MS = 350L;
    static final int MAX_RETRIES = 2;
    private static final int MAX_TRACKED_COMMANDS = 1_024;

    private final DeviceCommandRepository deviceCommandRepository;
    private final ControllableDeviceRepository controllableDeviceRepository;
    private final ControllerNodeRepository controllerNodeRepository;
    private final ControllerOperationalStateRepository controllerOperationalStateRepository;
    private final MqttService mqttService;
    private final ObjectMapper objectMapper;
    private final Map<String, TrackedCommand> trackedCommands = new ConcurrentHashMap<>();

    public DeviceCommandDeliveryWatchdog(DeviceCommandRepository deviceCommandRepository,
                                         ControllableDeviceRepository controllableDeviceRepository,
                                         ControllerNodeRepository controllerNodeRepository,
                                         ControllerOperationalStateRepository controllerOperationalStateRepository,
                                         MqttService mqttService,
                                         ObjectMapper objectMapper) {
        this.deviceCommandRepository = deviceCommandRepository;
        this.controllableDeviceRepository = controllableDeviceRepository;
        this.controllerNodeRepository = controllerNodeRepository;
        this.controllerOperationalStateRepository = controllerOperationalStateRepository;
        this.mqttService = mqttService;
        this.objectMapper = objectMapper;
    }

    /** Registers a successful initial publish without touching the DB. */
    public void trackPublished(DeviceCommand command, String deviceKey, String controllerKey) {
        if (command == null || command.getRequestId() == null || command.getRequestId().isBlank()
                || deviceKey == null || controllerKey == null || command.getExpiresAt() == null) {
            return;
        }
        trackedCommands.put(command.getRequestId(), new TrackedCommand(
                command.getRequestId(), deviceKey, controllerKey, command.getControllerNodeId(),
                command.getControllableDeviceId(), command.getCapabilityCode(), command.getParameters(),
                command.getRequestedAt(), command.getExpiresAt(), Instant.now()));
        trimTrackedCommands();
    }

    /** Removes a command immediately when a terminal ACK/timeout commits. */
    public void forget(String requestId) {
        if (requestId != null) {
            trackedCommands.remove(requestId);
        }
    }

    @Scheduled(fixedDelayString = "${casahost.commands.delivery-watchdog-ms:250}")
    public void retryMissingAcknowledgements() {
        Instant now = Instant.now();
        for (TrackedCommand tracked : trackedCommands.values()) {
            if (!tracked.expiresAt.isAfter(now)) {
                trackedCommands.remove(tracked.requestId, tracked);
                continue;
            }
            if (now.isBefore(tracked.publishedAt.plusMillis(ACK_DEADLINE_MS))
                    || (tracked.nextAttemptAt != null && now.isBefore(tracked.nextAttemptAt))) {
                continue;
            }
            inspect(tracked, now);
        }
    }

    private void inspect(TrackedCommand tracked, Instant now) {
        DeviceCommand command = deviceCommandRepository.findByRequestId(tracked.requestId).orElse(null);
        if (command == null || command.getStatus() != CommandStatus.SENT) {
            // PENDING may simply be waiting for the asynchronous SENT
            // bookkeeping. Terminal rows are removed immediately; no retry.
            if (command == null || isTerminal(command.getStatus())) {
                trackedCommands.remove(tracked.requestId, tracked);
            } else {
                tracked.nextAttemptAt = now.plusMillis(RETRY_BACKOFF_MS);
            }
            return;
        }
        if (tracked.attempts >= MAX_RETRIES) {
            tracked.nextAttemptAt = tracked.expiresAt;
            return;
        }

        ControllerNode controller = controllerNodeRepository.findById(tracked.controllerNodeId).orElse(null);
        ControllableDevice device = controllableDeviceRepository.findById(tracked.deviceId).orElse(null);
        if (!isReady(controller, tracked, device)) {
            // Do not count or spam retries while the controller is offline.
            tracked.nextAttemptAt = now.plusMillis(RETRY_BACKOFF_MS);
            return;
        }

        try {
            MqttService.PublishResult result = mqttService.publishCommand(
                    "casahost/v1/controllers/" + tracked.controllerKey + "/commands",
                    commandPayload(tracked));
            boolean published = result == MqttService.PublishResult.MQTT_PUBLISH_ACCEPTED;
            tracked.attempts++;
            tracked.nextAttemptAt = now.plusMillis(RETRY_BACKOFF_MS);
            log.info("[MQTT] command retry requestId={} attempt={} published={} internalPublishResult={}",
                    tracked.requestId, tracked.attempts, published, result);
        } catch (Exception ex) {
            tracked.attempts++;
            tracked.nextAttemptAt = now.plusMillis(RETRY_BACKOFF_MS);
            log.warn("[MQTT] command retry failed requestId={} attempt={} errorType={}",
                    tracked.requestId, tracked.attempts, ex.getClass().getSimpleName());
        }
    }

    private boolean isReady(ControllerNode controller, TrackedCommand tracked, ControllableDevice device) {
        if (controller == null || device == null
                || controller.getStatus() != ControllerStatus.ACTIVE
                || !tracked.controllerNodeId.equals(controller.getId())
                || !tracked.controllerNodeId.equals(device.getControllerNodeId())) {
            return false;
        }
        ControllerOperationalState state = controllerOperationalStateRepository
                .findByControllerNodeId(controller.getId()).orElse(null);
        return state != null
                && state.getAvailabilityStatus() == ControllerAvailability.ONLINE
                && state.getLastSeenAt() != null
                && state.getAppliedConfigurationVersion() != null
                && state.getAppliedConfigurationVersion().equals(controller.getConfigurationVersion())
                && mqttService.isReadyForCommands();
    }

    private String commandPayload(TrackedCommand tracked) throws Exception {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("requestId", tracked.requestId);
        payload.put("deviceKey", tracked.deviceKey);
        payload.put("capabilityCode", tracked.capabilityCode);
        try {
            payload.put("parameters", objectMapper.readValue(tracked.parameters, Object.class));
        } catch (Exception ignored) {
            payload.put("parameters", Map.of());
        }
        payload.put("issuedAt", tracked.requestedAt != null ? tracked.requestedAt.toString() : null);
        payload.put("expiresAt", tracked.expiresAt.toString());
        payload.put("protocolVersion", "1");
        return objectMapper.writeValueAsString(payload);
    }

    private void trimTrackedCommands() {
        if (trackedCommands.size() <= MAX_TRACKED_COMMANDS) {
            return;
        }
        trackedCommands.entrySet().stream()
                .sorted((left, right) -> left.getValue().publishedAt.compareTo(right.getValue().publishedAt))
                .limit(trackedCommands.size() - MAX_TRACKED_COMMANDS)
                .map(Map.Entry::getKey)
                .forEach(trackedCommands::remove);
    }

    private static boolean isTerminal(CommandStatus status) {
        return status == CommandStatus.SUCCESS || status == CommandStatus.FAILED
                || status == CommandStatus.REJECTED || status == CommandStatus.TIMEOUT;
    }

    private static final class TrackedCommand {
        private final String requestId;
        private final String deviceKey;
        private final String controllerKey;
        private final Long controllerNodeId;
        private final Long deviceId;
        private final String capabilityCode;
        private final String parameters;
        private final Instant requestedAt;
        private final Instant expiresAt;
        private final Instant publishedAt;
        private int attempts;
        private Instant nextAttemptAt;

        private TrackedCommand(String requestId, String deviceKey, String controllerKey,
                               Long controllerNodeId, Long deviceId, String capabilityCode,
                               String parameters, Instant requestedAt, Instant expiresAt,
                               Instant publishedAt) {
            this.requestId = requestId;
            this.deviceKey = deviceKey;
            this.controllerKey = controllerKey;
            this.controllerNodeId = controllerNodeId;
            this.deviceId = deviceId;
            this.capabilityCode = capabilityCode;
            this.parameters = parameters;
            this.requestedAt = requestedAt;
            this.expiresAt = expiresAt;
            this.publishedAt = publishedAt;
        }
    }
}
