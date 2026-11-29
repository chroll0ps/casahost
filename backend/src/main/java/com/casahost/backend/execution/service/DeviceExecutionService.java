package com.casahost.backend.execution.service;

import com.casahost.backend.devices.dto.OwnerDeviceResponse;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.ControllerNode;
import com.casahost.backend.devices.entity.ControllerStatus;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.ControllerNodeRepository;
import com.casahost.backend.devices.service.MqttService;
import com.casahost.backend.execution.entity.*;
import com.casahost.backend.execution.event.DeviceStateCommittedEvent;
import com.casahost.backend.execution.event.DeviceStateProvenance;
import com.casahost.backend.execution.event.DeviceStateCorrelationStatus;
import com.casahost.backend.execution.event.DeviceStateReason;
import com.casahost.backend.execution.repository.ControllerOperationalStateRepository;
import com.casahost.backend.execution.repository.DeviceCommandRepository;
import com.casahost.backend.execution.repository.DeviceControllerBindingRepository;
import com.casahost.backend.execution.repository.DeviceOperationalStateRepository;
import com.casahost.backend.permissions.service.DeviceAuthorizationService;
import com.casahost.backend.rules.event.TelemetryCommittedEvent;
import com.casahost.backend.ml.data.DataEnvironmentProvider;
import com.casahost.backend.ml.data.PhysicalSource;
import com.casahost.backend.ml.shadow.MlShadowTriggerService;
import com.casahost.backend.e2e.E2eDeviceCommandSimulator;
import com.casahost.backend.scenes.entity.SceneExecution;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;

@Slf4j
@Service
@RequiredArgsConstructor
public class DeviceExecutionService {

    private final DeviceAuthorizationService deviceAuthorizationService;
    private final ControllableDeviceRepository controllableDeviceRepository;
    private final ControllerNodeRepository controllerNodeRepository;
    private final DeviceCommandRepository deviceCommandRepository;
    private final DeviceControllerBindingRepository deviceControllerBindingRepository;
    private final DeviceOperationalStateRepository deviceOperationalStateRepository;
    private final ControllerOperationalStateRepository controllerOperationalStateRepository;
    private final DeviceSseEmitterService deviceSseEmitterService;
    private final DeviceCommandTransactionService deviceCommandTransactionService;
    private final DeviceCommandDeliveryWatchdog deviceCommandDeliveryWatchdog;
    private final DeviceCommandCompletionService deviceCommandCompletionService;
    private final MqttService mqttService;
    private final ObjectMapper objectMapper;
    private final ApplicationEventPublisher applicationEventPublisher;
    private final DataEnvironmentProvider dataEnvironmentProvider;
    private final MlShadowTriggerService mlShadowTriggerService;
    private final java.util.Optional<E2eDeviceCommandSimulator> e2eDeviceCommandSimulator;
    @Autowired
    @Qualifier("sceneTransactionTemplate")
    private TransactionTemplate deviceStateTransactionTemplate;
    @Qualifier("commandStatusExecutor")
    private final org.springframework.core.task.TaskExecutor commandStatusExecutor;
    private final ConcurrentHashMap<String, CommandEventState> commandEventStates = new ConcurrentHashMap<>();

    private static final class CommandEventState {
        private final Object monitor = new Object();
        private int activeOperations;
        private boolean terminalEventEmitted;
        private boolean sentEventReserved;
        private CompletableFuture<Void> sentEventCompletion;
        private CommandStatus terminalStatus;
    }

    @PostConstruct
    @Transactional
    public void onStartupCleanup() {
        // Clean up orphaned in-flight commands past expiry on restart without republishing
        Instant now = Instant.now();
        List<DeviceCommand> expired = deviceCommandRepository.findByStatusInAndExpiresAtBefore(
                List.of(CommandStatus.PENDING, CommandStatus.SENT), now);

        for (DeviceCommand cmd : expired) {
            cmd.setStatus(CommandStatus.TIMEOUT);
            cmd.setCompletedAt(now);
            cmd.setFailureCode("BACKEND_RESTART_EXPIRATION");
            deviceCommandRepository.save(cmd);
            deviceCommandCompletionService.notifyTerminalAfterCommit(cmd.getRequestId(), CommandStatus.TIMEOUT);
        }
        if (!expired.isEmpty()) {
            log.info("Cleaned up {} expired in-flight commands on startup", expired.size());
        }
    }

    @Scheduled(fixedRate = 1000)
    @Transactional
    public void sweepExpiredCommands() {
        Instant now = Instant.now();
        List<DeviceCommand> expired = deviceCommandRepository.findByStatusInAndExpiresAtBefore(
                List.of(CommandStatus.PENDING, CommandStatus.SENT), now);

        for (DeviceCommand candidate : expired) {
            CommandEventState eventState = acquireCommandEventState(candidate.getRequestId());
            // The candidate list is only a hint.  Re-read under a row lock so
            // a near-simultaneous ACK SUCCESS wins over the timeout sweep.
            DeviceCommand cmd = findCommandForTransition(candidate.getRequestId()).orElse(null);
            if (cmd == null || (cmd.getStatus() != CommandStatus.PENDING && cmd.getStatus() != CommandStatus.SENT)) {
                releaseCommandEventStateAfterTransaction(candidate.getRequestId(), eventState);
                continue;
            }
            try {
                synchronized (eventState.monitor) {
                    cmd.setStatus(CommandStatus.TIMEOUT);
                    cmd.setCompletedAt(now);
                    cmd.setFailureCode("TTL_EXPIRED");
                    deviceCommandRepository.save(cmd);
                    deviceCommandCompletionService.notifyTerminalAfterCommit(cmd.getRequestId(), CommandStatus.TIMEOUT);
                    forgetDeliveryAfterCommit(cmd.getRequestId());

                    eventState.terminalEventEmitted = true;
                    eventState.terminalStatus = CommandStatus.TIMEOUT;
                }
                deviceSseEmitterService.emitCommandStatusAfterCommit(cmd.getControllableDeviceId(), "DEVICE_COMMAND_TIMEOUT",
                        new DeviceSseEmitterService.DeviceCommandStatusEvent(cmd.getRequestId(),
                                cmd.getControllableDeviceId(), "TIMEOUT", cmd.getFailureCode(),
                                cmd.getCompletedAt(), null));
            } finally {
                releaseCommandEventStateAfterTransaction(cmd.getRequestId(), eventState);
            }
        }
    }

    public Map<String, Object> executeOwnerCommand(Long userId, Long deviceId, String capabilityCode, String parametersJson) {
        return executeOwnerCommand(userId, deviceId, capabilityCode, parametersJson, null);
    }

    /**
     * Assistant-origin command dispatch.  The proposal service supplies a
     * stable request id so retries are idempotent and the durable origin is
     * excluded from DIRECT_MANUAL_OWNER learning extraction.
     */
    public Map<String, Object> executeAssistantCommand(Long userId, Long deviceId, String capabilityCode,
                                                        String parametersJson, String requestId) {
        if (requestId == null || requestId.isBlank() || requestId.length() > 64 || !requestId.startsWith("cmd_")) {
            throw new IllegalArgumentException("ASSISTANT_REQUEST_ID_INVALID");
        }
        if (e2eDeviceCommandSimulator.isPresent()) {
            // Keep the canonical execution entry point and re-run the same
            // Owner authorization boundary before handing to the test sink.
            var authorization = deviceAuthorizationService.resolveOwnerDeviceDetail(userId, deviceId);
            if (!Boolean.TRUE.equals(authorization.getCanView())
                    || !Boolean.TRUE.equals(authorization.getCanControl())
                    || authorization.getAllowedCommands() == null
                    || !authorization.getAllowedCommands().contains(capabilityCode)) {
                throw new SecurityException("User is not authorized to control device: " + deviceId);
            }
            return e2eDeviceCommandSimulator.get().execute(userId, deviceId, capabilityCode, parametersJson, requestId);
        }
        return executeCommandInternal(userId, deviceId, capabilityCode, parametersJson, null,
                requestId, DeviceCommandOrigin.ASSISTANT);
    }

    /**
     * Internal Scene dispatch variant. The Scene execution ID is server-owned
     * and is persisted on the command before it is published.
     */
    public Map<String, Object> executeOwnerCommand(Long userId, Long deviceId, String capabilityCode,
                                                    String parametersJson, SceneExecution sceneExecution) {
        return executeCommandInternal(userId, deviceId, capabilityCode, parametersJson, sceneExecution,
                null, DeviceCommandOrigin.OWNER);
    }

    private Map<String, Object> executeCommandInternal(Long userId, Long deviceId, String capabilityCode,
                                                        String parametersJson, SceneExecution sceneExecution,
                                                        String requestIdOverride, DeviceCommandOrigin origin) {
        // 1. Phase 25E Precedence Authorization.  The source-scoped context
        // resolves authorization and command preconditions in one read-only
        // transaction, avoiding repeated pooled-connection round trips.
        DeviceAuthorizationService.OwnerCommandContext commandContext =
                deviceAuthorizationService.resolveOwnerCommandContext(userId, deviceId, capabilityCode);
        boolean legacyAuthorizationPath = commandContext == null;
        OwnerDeviceResponse devAuth;
        ControllableDevice device;
        ControllerNode controllerNode;
        DeviceControllerBinding binding;
        ControllerOperationalState controllerState;
        if (commandContext != null) {
            devAuth = commandContext.authorization();
            device = commandContext.device();
            controllerNode = commandContext.controllerNode();
            binding = commandContext.binding();
            controllerState = commandContext.controllerState();
        } else {
            // Compatibility fallback for focused test doubles and older
            // integrations that only implement the original detail method.
            devAuth = deviceAuthorizationService.resolveOwnerDeviceDetail(userId, deviceId);
            device = controllableDeviceRepository.findById(deviceId)
                    .orElseThrow(() -> new IllegalArgumentException("Device not found: " + deviceId));
            controllerNode = null;
            binding = null;
            controllerState = null;
        }
        if (!Boolean.TRUE.equals(devAuth.getCanView()) || !Boolean.TRUE.equals(devAuth.getCanControl())) {
            throw new SecurityException("User is not authorized to control device: " + deviceId);
        }
        if (devAuth.getAllowedCommands() == null || !devAuth.getAllowedCommands().contains(capabilityCode)) {
            throw new IllegalArgumentException("Capability command is not allowed for user: " + capabilityCode);
        }

        // Stable assistant request ids make duplicate confirmations/retries
        // return the already-created command instead of publishing twice.
        if (requestIdOverride != null) {
            DeviceCommand existing = deviceCommandRepository.findByRequestId(requestIdOverride).orElse(null);
            if (existing != null) {
                if (!Objects.equals(existing.getControllableDeviceId(), deviceId)
                        || !Objects.equals(existing.getRequestedByUserId(), userId)
                        || !Objects.equals(existing.getCapabilityCode(), capabilityCode)) {
                    throw new SecurityException("ASSISTANT_REQUEST_ID_REUSE_MISMATCH");
                }
                return Map.of("commandId", existing.getId(), "requestId", existing.getRequestId(), "status", existing.getStatus().name());
            }
        }

        // 2. Controller Assignment Precondition
        if (controllerNode == null && device.getControllerNodeId() == null) {
            throw new IllegalStateException("CONTROLLER_NOT_ASSIGNED");
        }
        if (controllerNode == null) {
            controllerNode = controllerNodeRepository.findById(device.getControllerNodeId())
                    .orElseThrow(() -> new IllegalStateException("CONTROLLER_NOT_ASSIGNED"));
        }

        if (controllerNode.getStatus() != ControllerStatus.ACTIVE) {
            throw new IllegalStateException("CONTROLLER_INACTIVE");
        }

        // 3. Hardware Binding Precondition
        if (binding == null) {
            binding = deviceControllerBindingRepository.findByControllableDeviceId(deviceId)
                    .orElseThrow(() -> new IllegalStateException("DEVICE_BINDING_MISSING"));
        }
        // binding validated

        // 4. Controller Operational Readiness Precondition
        if (controllerState == null) {
            controllerState = controllerOperationalStateRepository.findByControllerNodeId(controllerNode.getId())
                    .orElse(null);
        }

        if (controllerState == null || controllerState.getAvailabilityStatus() != ControllerAvailability.ONLINE
                || controllerState.getLastSeenAt() == null) {
            throw new IllegalStateException("CONTROLLER_OFFLINE");
        }

        if (controllerState.getAppliedConfigurationVersion() == null
                || !controllerState.getAppliedConfigurationVersion().equals(controllerNode.getConfigurationVersion())) {
            throw new IllegalStateException("CONTROLLER_CONFIGURATION_OUT_OF_SYNC");
        }

        // 5. Parameter Boundary Validation
        validateParameters(capabilityCode, parametersJson);

        // 6. Create DeviceCommand Record
        String requestId = requestIdOverride != null
                ? requestIdOverride
                : "cmd_" + UUID.randomUUID().toString().replace("-", "");
        Instant now = Instant.now();
        int ttlSeconds = "UNLOCK".equalsIgnoreCase(capabilityCode) ? 5 : 15;
        Instant expiresAt = now.plusSeconds(ttlSeconds);

        DeviceCommand cmd = DeviceCommand.builder()
                .requestId(requestId)
                .controllableDeviceId(deviceId)
                .controllerNodeId(controllerNode.getId())
                .requestedByUserId(userId)
                .capabilityCode(capabilityCode)
                .parameters(parametersJson != null && !parametersJson.isBlank() ? parametersJson : "{}")
                .status(CommandStatus.PENDING)
                .requestedAt(now)
                .expiresAt(expiresAt)
                .protocolVersion("1")
                .origin(origin == null ? DeviceCommandOrigin.OWNER : origin)
                .sceneExecution(sceneExecution)
                .dataEnvironment(dataEnvironmentProvider.current())
                .physicalSource(controllerNode.getPhysicalSource() == null ? PhysicalSource.UNKNOWN : controllerNode.getPhysicalSource())
                .build();

        cmd = deviceCommandTransactionService.createPending(cmd);
        log.info("Command {} committed as PENDING before MQTT publication", requestId);

        // Shadow evaluation is a post-terminal, asynchronous observer. It
        // never participates in authorization, MQTT publication, or command
        // transaction success/failure.
        mlShadowTriggerService.watchCommand(requestId,
                org.slf4j.MDC.get(com.casahost.backend.common.security.CorrelationIdFilter.MDC_CORRELATION_ID_KEY));

        deviceSseEmitterService.emitDeviceEvent(deviceId, "DEVICE_COMMAND_PENDING",
                Map.of("requestId", requestId, "status", "PENDING"));

        // 7. Build the payload after the PENDING transaction has committed
        String topic = String.format("casahost/v1/controllers/%s/commands", controllerNode.getControllerKey());
        Map<String, Object> payloadMap = new LinkedHashMap<>();
        payloadMap.put("requestId", requestId);
        payloadMap.put("deviceKey", device.getDeviceKey());
        payloadMap.put("capabilityCode", capabilityCode);
        try {
            payloadMap.put("parameters", objectMapper.readValue(cmd.getParameters(), Object.class));
        } catch (Exception e) {
            payloadMap.put("parameters", Collections.emptyMap());
        }
        payloadMap.put("issuedAt", now.toString());
        payloadMap.put("expiresAt", expiresAt.toString());
        payloadMap.put("protocolVersion", "1");

        // 8. Publish only after the requestId is committed and visible to the ACK transaction
        MqttService.PublishResult publishResult = MqttService.PublishResult.MQTT_PUBLISH_EXCEPTION;
        try {
            publishResult = mqttService.publishCommand(topic, objectMapper.writeValueAsString(payloadMap));
        } catch (Exception e) {
            log.warn("MQTT command publish preparation failed requestId={} exceptionClass={}",
                    requestId, e.getClass().getSimpleName());
        }
        boolean published = publishResult == MqttService.PublishResult.MQTT_PUBLISH_ACCEPTED;
        if (!published) {
            log.warn("MQTT command not accepted requestId={} internalPublishResult={}", requestId, publishResult);
            if (!deviceCommandTransactionService.markPublishFailedIfPending(requestId, Instant.now())) {
                log.info("Command {} already left PENDING; publish failure did not overwrite its status", requestId);
            } else {
                cmd.setStatus(CommandStatus.FAILED);
                cmd.setFailureCode("MQTT_PUBLISH_FAILED");
                cmd.setCompletedAt(Instant.now());
                deviceSseEmitterService.emitCommandStatusAfterCommit(deviceId, "DEVICE_COMMAND_FAILED",
                        new DeviceSseEmitterService.DeviceCommandStatusEvent(requestId, deviceId,
                                "FAILED", "MQTT_PUBLISH_FAILED", cmd.getCompletedAt(), null));
            }
        }

        // 9. Persist SENT off the HTTP request thread in the running
        // application.  The PENDING row and MQTT publication already provide
        // the durable hand-off; the conditional update remains authoritative
        // and cannot overwrite a racing ACK/timeout.  The legacy path is kept
        // synchronous for focused test doubles that do not provide the
        // production command context.
        CommandEventState eventState = null;
        if (legacyAuthorizationPath) {
            eventState = acquireCommandEventState(requestId);
            CompletableFuture<Void> sentEventCompletion = null;
            boolean sentEventRequired = false;
            try {
                synchronized (eventState.monitor) {
                    if (published && !eventState.terminalEventEmitted) {
                        if (deviceCommandTransactionService.markSentIfPending(requestId, Instant.now())) {
                            cmd.setStatus(CommandStatus.SENT);
                            eventState.sentEventReserved = true;
                            eventState.sentEventCompletion = new CompletableFuture<>();
                            sentEventCompletion = eventState.sentEventCompletion;
                            sentEventRequired = true;
                        }
                    }
                }

                if (sentEventRequired) {
                    try {
                        deviceSseEmitterService.emitDeviceEvent(deviceId, "DEVICE_COMMAND_SENT",
                                Map.of("requestId", requestId, "status", "SENT"));
                    } finally {
                        sentEventCompletion.complete(null);
                    }
                }
            } finally {
                releaseCommandEventStateAfterTransaction(requestId, eventState);
            }
        } else if (published) {
            cmd.setStatus(CommandStatus.SENT);
            if (deviceCommandDeliveryWatchdog != null) {
                deviceCommandDeliveryWatchdog.trackPublished(cmd, device.getDeviceKey(), controllerNode.getControllerKey());
            }
            scheduleSentTransition(requestId, deviceId);
        }

        // The command row was already durably inserted above.  Avoid a second
        // round-trip just to populate a 202 response: the local entity plus
        // the command-event state carry the authoritative status observed by
        // this request.  A terminal ACK that races this path records its
        // status on eventState before the monitor is released.
        CommandStatus responseStatus = eventState != null && eventState.terminalStatus != null
                ? eventState.terminalStatus
                : (cmd.getStatus() != null ? cmd.getStatus() : (published ? CommandStatus.SENT : CommandStatus.FAILED));
        if (legacyAuthorizationPath) {
            // Preserve the exact legacy/test-double behavior when the
            // source-scoped context is unavailable.
            DeviceCommand currentCommand = deviceCommandRepository.findByRequestId(requestId).orElse(cmd);
            responseStatus = currentCommand.getStatus();
        }
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("commandId", cmd.getId());
        res.put("requestId", cmd.getRequestId());
        res.put("status", responseStatus.name());
        return res;
    }

    private void scheduleSentTransition(String requestId, Long deviceId) {
        try {
            commandStatusExecutor.execute(() -> {
                if (deviceCommandTransactionService.markSentIfPending(requestId, Instant.now())) {
                    deviceSseEmitterService.emitDeviceEvent(deviceId, "DEVICE_COMMAND_SENT",
                            Map.of("requestId", requestId, "status", "SENT"));
                }
            });
        } catch (RuntimeException rejected) {
            log.warn("Command {} SENT transition was queued unsuccessfully; status remains PENDING until recovery", requestId);
        }
    }

    @Transactional
    public void handleCommandAck(String controllerKey, String requestId, String statusStr, String errorCode) {
        if (requestId == null || requestId.isBlank()) {
            log.warn("Ignoring ACK without requestId from controller {}", controllerKey);
            return;
        }
        CommandEventState eventState = acquireCommandEventState(requestId);
        String terminalEventName = null;
        Long terminalDeviceId = null;
        DeviceSseEmitterService.DeviceCommandStatusEvent terminalEventData = null;
        try {
            synchronized (eventState.monitor) {
                // A prior ACK/timeout may have committed its terminal state
                // while this callback was waiting for the monitor.  Avoid a
                // duplicate terminal transition before consulting the DB.
                if (eventState.terminalEventEmitted) {
                    log.debug("Duplicate ACK received for already completed command {}", requestId);
                    return;
                }

                DeviceCommand cmd = findCommandForTransition(requestId).orElse(null);
                if (cmd == null) {
                    log.warn("Received ACK for unknown requestId: {}", requestId);
                    return;
                }

                ControllerNode controllerNode = controllerNodeRepository.findByControllerKey(controllerKey).orElse(null);
                if (controllerNode == null || !cmd.getControllerNodeId().equals(controllerNode.getId())) {
                    log.warn("ACK controller mismatch for requestId {}", requestId);
                    return;
                }

                if (cmd.getStatus() == CommandStatus.SUCCESS || cmd.getStatus() == CommandStatus.FAILED
                        || cmd.getStatus() == CommandStatus.REJECTED || cmd.getStatus() == CommandStatus.TIMEOUT) {
                    log.debug("Duplicate ACK received for already completed command {}", requestId);
                    return;
                }

                Instant now = Instant.now();
                cmd.setAcknowledgedAt(now);
                cmd.setCompletedAt(now);

                if ("SUCCESS".equalsIgnoreCase(statusStr)) {
                    cmd.setStatus(CommandStatus.SUCCESS);
                    deviceCommandRepository.save(cmd);
                    deviceCommandCompletionService.notifyTerminalAfterCommit(requestId, CommandStatus.SUCCESS);
                    log.info("Command {} for device {} marked SUCCESS", requestId, cmd.getControllableDeviceId());
                    eventState.terminalEventEmitted = true;
                    eventState.terminalStatus = CommandStatus.SUCCESS;
                    terminalEventName = "DEVICE_COMMAND_SUCCESS";
                    terminalDeviceId = cmd.getControllableDeviceId();
                    terminalEventData = new DeviceSseEmitterService.DeviceCommandStatusEvent(requestId,
                            cmd.getControllableDeviceId(), "SUCCESS", null, now, null);
                } else if ("REJECTED".equalsIgnoreCase(statusStr)) {
                    cmd.setStatus(CommandStatus.REJECTED);
                    cmd.setFailureCode(errorCode != null ? errorCode : "CONTROLLER_REJECTED");
                    deviceCommandRepository.save(cmd);
                    deviceCommandCompletionService.notifyTerminalAfterCommit(requestId, CommandStatus.REJECTED);
                    log.warn("Command {} for device {} marked REJECTED ({})", requestId, cmd.getControllableDeviceId(), cmd.getFailureCode());
                    eventState.terminalEventEmitted = true;
                    eventState.terminalStatus = CommandStatus.REJECTED;
                    terminalEventName = "DEVICE_COMMAND_REJECTED";
                    terminalDeviceId = cmd.getControllableDeviceId();
                    terminalEventData = new DeviceSseEmitterService.DeviceCommandStatusEvent(requestId,
                            cmd.getControllableDeviceId(), "REJECTED", cmd.getFailureCode(), now, null);
                } else {
                    cmd.setStatus(CommandStatus.FAILED);
                    cmd.setFailureCode(errorCode != null ? errorCode : "EXECUTION_FAILED");
                    deviceCommandRepository.save(cmd);
                    deviceCommandCompletionService.notifyTerminalAfterCommit(requestId, CommandStatus.FAILED);
                    log.warn("Command {} for device {} marked FAILED ({})", requestId, cmd.getControllableDeviceId(), cmd.getFailureCode());
                    eventState.terminalEventEmitted = true;
                    eventState.terminalStatus = CommandStatus.FAILED;
                    terminalEventName = "DEVICE_COMMAND_FAILED";
                    terminalDeviceId = cmd.getControllableDeviceId();
                    terminalEventData = new DeviceSseEmitterService.DeviceCommandStatusEvent(requestId,
                            cmd.getControllableDeviceId(), "FAILED", cmd.getFailureCode(), now, null);
                }

                if (terminalEventName != null) {
                    forgetDeliveryAfterCommit(requestId);
                }
            }

            if (terminalEventName != null) {
                deviceSseEmitterService.emitCommandStatusAfterCommit(terminalDeviceId,
                        terminalEventName, terminalEventData);
            }
        } finally {
            releaseCommandEventStateAfterTransaction(requestId, eventState);
        }
    }

    private CommandEventState acquireCommandEventState(String requestId) {
        return commandEventStates.compute(requestId, (key, current) -> {
            CommandEventState state = current != null ? current : new CommandEventState();
            state.activeOperations++;
            return state;
        });
    }

    /**
     * ACK and timeout workers must serialize against one another.  The
     * pessimistic row lock is the cross-instance guard; the fallback keeps
     * focused Mockito/unit callers that only stub the original lookup path
     * compatible.
     */
    private Optional<DeviceCommand> findCommandForTransition(String requestId) {
        Optional<DeviceCommand> locked = deviceCommandRepository.findByRequestIdForUpdate(requestId);
        return locked.isPresent() ? locked : deviceCommandRepository.findByRequestId(requestId);
    }

    /**
     * A retry must remain armed until the terminal database transition is
     * durable.  Removing it before commit would lose recovery if the ACK or
     * timeout transaction rolled back.
     */
    private void forgetDeliveryAfterCommit(String requestId) {
        if (deviceCommandDeliveryWatchdog == null) {
            return;
        }
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            deviceCommandDeliveryWatchdog.forget(requestId);
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                deviceCommandDeliveryWatchdog.forget(requestId);
            }
        });
    }

    private void releaseCommandEventState(String requestId, CommandEventState eventState) {
        commandEventStates.computeIfPresent(requestId, (key, current) -> {
            if (current != eventState) {
                return current;
            }
            current.activeOperations--;
            return current.activeOperations == 0 ? null : current;
        });
    }

    private void releaseCommandEventStateAfterTransaction(String requestId, CommandEventState eventState) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            releaseCommandEventState(requestId, eventState);
            return;
        }

        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                releaseCommandEventState(requestId, eventState);
            }
        });
    }

    public void handleDeviceState(String controllerKey, String deviceKey, String stateJson) {
        for (int attempt = 0; attempt < 2; attempt++) {
            try {
                deviceStateTransactionTemplate.executeWithoutResult(status ->
                        handleDeviceStateInTransaction(controllerKey, deviceKey, stateJson));
                return;
            } catch (DataIntegrityViolationException race) {
                // Two instances can both observe the first state row as
                // absent. Retry once in a fresh transaction so the winner's
                // row is locked and the revision remains monotonic.
                if (attempt == 1) {
                    throw race;
                }
            }
        }
    }

    private void handleDeviceStateInTransaction(String controllerKey, String deviceKey, String stateJson) {
        ControllerNode node = controllerNodeRepository.findByControllerKey(controllerKey).orElse(null);
        ControllableDevice device = controllableDeviceRepository.findByDeviceKey(deviceKey).orElse(null);

        if (node == null || device == null || !node.getId().equals(device.getControllerNodeId())
                || node.getPropertyId() == null || !node.getPropertyId().equals(device.getPropertyId())) {
            log.warn("Device state mismatch: topic controllerKey={}, deviceKey={}", controllerKey, deviceKey);
            return;
        }

        StatePayloadSnapshot incoming = parseStatePayload(stateJson);
        DeviceStateProvenance provenance = resolveStateProvenance(incoming, device, node);
        DeviceStateReason stateReason = resolveStateReason(incoming, provenance);
        DeviceOperationalState opState = deviceOperationalStateRepository.findByControllableDeviceIdForUpdate(device.getId())
                .orElseGet(() -> DeviceOperationalState.builder()
                        .controllableDeviceId(device.getId())
                        .build());

        String previousStateJson = knownPreviousState(opState.getStatePayload(), opState.getLastConfirmedAt());
        JsonNode previousState = parseCanonicalStateOrNull(previousStateJson);
        boolean stateChanged = previousState == null || !previousState.equals(incoming.canonicalState());

        // QoS 1 and controller retries can deliver the same command STATE
        // more than once. Once the identical requestId/state is already the
        // durable operational snapshot, it is not a new device event: do not
        // advance the revision or fan out a second SSE/rule evaluation.
        String previousRequestId = requestIdFromStatePayload(opState.getStatePayload());
        if (!stateChanged && incoming.requestId() != null
                && incoming.requestId().equals(previousRequestId)) {
            log.debug("Ignoring duplicate STATE requestId={} for device {}", incoming.requestId(), deviceKey);
            return;
        }

        long previousRevision = opState.getStateRevision() == null ? 0L : opState.getStateRevision();
        long stateRevision = Math.incrementExact(previousRevision);

        opState.setStatePayload(stateJson != null ? stateJson : "{}");
        opState.setStateRevision(stateRevision);
        Instant confirmedAt = Instant.now();
        opState.setLastConfirmedAt(confirmedAt);
        deviceOperationalStateRepository.save(opState);
        log.info("Device {} ({}) updated statePayload: {}", device.getId(), deviceKey, stateJson);

        // The typed event is published inside this transaction and delivered
        // only by an AFTER_COMMIT listener. No Owner SSE can observe a state
        // that later rolls back, and C2B-3 remains inactive.
        applicationEventPublisher.publishEvent(new DeviceStateCommittedEvent(
                device.getPropertyId(),
                device.getRoomId(),
                device.getId(),
                deviceKey,
                node.getId(),
                node.getControllerKey(),
                previousStateJson,
                incoming.canonicalStateJson(),
                stateRevision,
                stateChanged,
                stateJson,
                confirmedAt,
                provenance,
                stateReason));
    }

    @Transactional
    public void handleDeviceTelemetry(String controllerKey, String deviceKey, String telemetryJson) {
        ControllerNode node = controllerNodeRepository.findByControllerKey(controllerKey).orElse(null);
        ControllableDevice device = controllableDeviceRepository.findByDeviceKey(deviceKey).orElse(null);

        if (node == null || device == null || !node.getId().equals(device.getControllerNodeId())) {
            return;
        }

        // Telemetry and STATE share one operational row. Lock it here too so
        // a stale telemetry entity cannot overwrite a newer state revision.
        DeviceOperationalState opState = deviceOperationalStateRepository.findByControllableDeviceIdForUpdate(device.getId())
                .orElseGet(() -> DeviceOperationalState.builder()
                        .controllableDeviceId(device.getId())
                        .build());

        opState.setLatestTelemetry(telemetryJson != null ? telemetryJson : "{}");
        // Note: latestTelemetry does NOT update lastConfirmedAt per contract
        deviceOperationalStateRepository.save(opState);

        // Publish an internal event that is delivered only after this
        // telemetry transaction commits.  The existing Owner SSE event is
        // intentionally unchanged; Rule evaluation is a separate backend
        // concern and is queued asynchronously by its listener.
        applicationEventPublisher.publishEvent(new TelemetryCommittedEvent(
                device.getPropertyId(), device.getId(), deviceKey, telemetryJson, Instant.now()));

        // Owner telemetry fanout is handled by an AFTER_COMMIT listener.  Do
        // not send SSE from this transaction (or from the MQTT callback lane):
        // a slow browser must never hold the operational-state row lock or
        // delay command/STATE processing.
    }

    @Transactional
    public void handleControllerAvailability(String controllerKey, String statusStr) {
        ControllerNode node = controllerNodeRepository.findByControllerKey(controllerKey).orElse(null);
        if (node == null) return;

        ControllerOperationalState state = controllerOperationalStateRepository.findByControllerNodeIdForUpdate(node.getId())
                .orElseGet(() -> ControllerOperationalState.builder()
                        .controllerNodeId(node.getId())
                        .build());

        Instant observedTime = Instant.now();
        state.setLastSeenAt(observedTime);

        boolean isOnline = "ONLINE".equalsIgnoreCase(statusStr);
        ControllerAvailability nextStatus = isOnline ? ControllerAvailability.ONLINE : ControllerAvailability.OFFLINE;
        ControllerAvailability previousStatus = state.getAvailabilityStatus();
        state.setAvailabilityStatus(nextStatus);
        controllerOperationalStateRepository.save(state);

        // Availability is retained by MQTT and may be replayed on every
        // subscription/reconnect.  Persist the observation/lastSeenAt for
        // readiness, but only fan out a semantic transition.  Replaying
        // ONLINE while already ONLINE (or OFFLINE while already OFFLINE)
        // must not create duplicate Owner SSE work or churn the UI.
        if (previousStatus == nextStatus) {
            return;
        }

        String eventName = isOnline ? "CONTROLLER_ONLINE" : "CONTROLLER_OFFLINE";
        deviceSseEmitterService.emitControllerEvent(node.getId(), eventName,
                Map.of("controllerKey", controllerKey, "status", state.getAvailabilityStatus().name(), "observedAt", observedTime.toString()));
    }

    @Transactional
    public void resetDeviceConfirmedStateOnRebind(Long controllableDeviceId) {
        DeviceOperationalState opState = deviceOperationalStateRepository
                .findByControllableDeviceIdForUpdate(controllableDeviceId).orElse(null);
        if (opState != null) {
            opState.setStatePayload("{}");
            opState.setLastConfirmedAt(null); // NULL until new assigned controller confirms state
            deviceOperationalStateRepository.save(opState);
        }
    }

    private void validateParameters(String capabilityCode, String parametersJson) {
        if (parametersJson == null || parametersJson.isBlank()) return;
        try {
            JsonNode node = objectMapper.readTree(parametersJson);
            if ("SET_BRIGHTNESS".equalsIgnoreCase(capabilityCode) && node.has("brightness")) {
                int b = node.get("brightness").asInt();
                if (b < 0 || b > 100) {
                    throw new IllegalArgumentException("SET_BRIGHTNESS must be between 0 and 100");
                }
            } else if ("SET_POSITION".equalsIgnoreCase(capabilityCode) && node.has("position")) {
                int p = node.get("position").asInt();
                if (p < 0 || p > 100) {
                    throw new IllegalArgumentException("SET_POSITION must be between 0 and 100");
                }
            }
        } catch (Exception e) {
            if (e instanceof IllegalArgumentException) throw (IllegalArgumentException) e;
            throw new IllegalArgumentException("Invalid command parameters format");
        }
    }

    private DeviceStateProvenance resolveStateProvenance(StatePayloadSnapshot incoming,
                                                          ControllableDevice device,
                                                          ControllerNode node) {
        // BOOT_SYNC is a reconciliation baseline. Even a stale or forged
        // requestId must never attach historical command lineage to it.
        if (incoming.stateReason() == DeviceStateReason.BOOT_SYNC) {
            return incoming.requestIdPresent()
                    ? DeviceStateProvenance.invalid(null)
                    : DeviceStateProvenance.uncorrelated();
        }
        if (!incoming.requestIdPresent()) {
            return DeviceStateProvenance.uncorrelated();
        }

        String requestId = incoming.requestId();
        if (!isWellFormedRequestId(requestId)) {
            log.warn("Ignoring malformed STATE requestId for device {}", device.getDeviceKey());
            return DeviceStateProvenance.invalid(requestId);
        }

        DeviceCommand command = deviceCommandRepository.findByRequestId(requestId).orElse(null);
        if (command == null
                || !Objects.equals(command.getControllableDeviceId(), device.getId())
                || !Objects.equals(command.getControllerNodeId(), node.getId())) {
            log.warn("STATE requestId {} did not resolve to the topic device/controller", requestId);
            return DeviceStateProvenance.invalid(requestId);
        }

        // Device commands carry a bounded TTL.  Treat a retained STATE that
        // reappears after that TTL as untrusted lineage while still accepting
        // and persisting the physical state itself.  Exact requestId remains
        // the primary match; this is only a stale-replay safety check.
        if (command.getExpiresAt() != null && Instant.now().isAfter(command.getExpiresAt())) {
            log.warn("STATE requestId {} is outside the command validity window", requestId);
            return DeviceStateProvenance.invalid(requestId);
        }
        if (command.getStatus() == CommandStatus.FAILED
                || command.getStatus() == CommandStatus.REJECTED
                || command.getStatus() == CommandStatus.TIMEOUT) {
            log.warn("STATE requestId {} belongs to a non-successful command", requestId);
            return DeviceStateProvenance.invalid(requestId);
        }
        if (command.getId() == null) {
            log.warn("STATE requestId {} resolved to a command without a durable id", requestId);
            return DeviceStateProvenance.invalid(requestId);
        }

        SceneExecution sceneExecution = command.getSceneExecution();
        if (sceneExecution == null) {
            return DeviceStateProvenance.correlated(requestId, command.getId(), null,
                    null, null, null, null, null);
        }

        // A command is trusted only when its linked SceneExecution still has
        // the same property.  This prevents a corrupt or stale relation from
        // attributing state to another property's automation chain.
        if (sceneExecution.getProperty() == null
                || !Objects.equals(sceneExecution.getProperty().getId(), device.getPropertyId())) {
            log.warn("STATE requestId {} has a cross-property SceneExecution link", requestId);
            return DeviceStateProvenance.invalid(requestId);
        }

        if (sceneExecution.getId() == null) {
            log.warn("STATE requestId {} resolved to a SceneExecution without a durable id", requestId);
            return DeviceStateProvenance.invalid(requestId);
        }
        try {
            return DeviceStateProvenance.correlated(
                    requestId,
                    command.getId(),
                    sceneExecution.getId(),
                    sceneExecution.getOriginType(),
                    sceneExecution.getCausalChainId(),
                    sceneExecution.getAutomationDepth(),
                    sceneExecution.getOriginScheduleRunId(),
                    sceneExecution.getOriginRuleExecutionId());
        } catch (IllegalArgumentException invalidLineage) {
            log.warn("STATE requestId {} has invalid persisted SceneExecution lineage", requestId);
            return DeviceStateProvenance.invalid(requestId);
        }
    }

    private DeviceStateReason resolveStateReason(StatePayloadSnapshot incoming,
                                                  DeviceStateProvenance provenance) {
        if (incoming.stateReason() == DeviceStateReason.BOOT_SYNC) {
            return DeviceStateReason.BOOT_SYNC;
        }
        if (provenance.correlationStatus() == DeviceStateCorrelationStatus.CORRELATED) {
            return DeviceStateReason.COMMAND;
        }
        return incoming.stateReason() == DeviceStateReason.EXTERNAL
                ? DeviceStateReason.EXTERNAL
                : DeviceStateReason.UNKNOWN;
    }

    private boolean isWellFormedRequestId(String requestId) {
        if (requestId == null || requestId.length() < 6 || requestId.length() > 64
                || !requestId.startsWith("cmd_")) {
            return false;
        }
        for (int i = 4; i < requestId.length(); i++) {
            char ch = requestId.charAt(i);
            if (!(ch == '-' || ch == '_' || ch >= '0' && ch <= '9'
                    || ch >= 'A' && ch <= 'Z' || ch >= 'a' && ch <= 'z')) {
                return false;
            }
        }
        return true;
    }

    private StatePayloadSnapshot parseStatePayload(String stateJson) {
        if (stateJson == null || stateJson.isBlank() || stateJson.length() > 2000) {
            throw new IllegalArgumentException("Invalid device state payload");
        }
        try {
            JsonNode envelope = objectMapper.readTree(stateJson);
            if (envelope == null || !envelope.isObject()) {
                throw new IllegalArgumentException("Invalid device state payload");
            }
            JsonNode canonical = envelope.has("state") ? envelope.get("state") : envelope;
            if (canonical == null || !canonical.isObject()) {
                throw new IllegalArgumentException("Invalid device state object");
            }
            String canonicalJson = objectMapper.writeValueAsString(canonical);
            if (canonicalJson.length() > 2000) {
                throw new IllegalArgumentException("Device state payload is too large");
            }

            JsonNode requestIdNode = envelope.get("requestId");
            boolean requestIdPresent = requestIdNode != null && !requestIdNode.isMissingNode();
            String requestId = requestIdPresent && requestIdNode.isTextual()
                    ? requestIdNode.textValue() : null;
            DeviceStateReason stateReason = parseStateReason(envelope.get("stateReason"));
            return new StatePayloadSnapshot(canonical.deepCopy(), canonicalJson,
                    requestId, requestIdPresent, stateReason);
        } catch (JsonProcessingException ex) {
            throw new IllegalArgumentException("Invalid device state payload");
        }
    }

    private DeviceStateReason parseStateReason(JsonNode reasonNode) {
        if (reasonNode == null || !reasonNode.isTextual()) {
            return DeviceStateReason.UNKNOWN;
        }
        return switch (reasonNode.textValue().trim().toUpperCase(Locale.ROOT)) {
            case "COMMAND" -> DeviceStateReason.COMMAND;
            case "BOOT_SYNC" -> DeviceStateReason.BOOT_SYNC;
            case "EXTERNAL" -> DeviceStateReason.EXTERNAL;
            default -> DeviceStateReason.UNKNOWN;
        };
    }

    private String knownPreviousState(String statePayload, Instant lastConfirmedAt) {
        if (lastConfirmedAt == null || statePayload == null || statePayload.isBlank()) {
            return null;
        }
        JsonNode canonical = parseCanonicalStateOrNull(statePayload);
        if (canonical == null) {
            return null;
        }
        try {
            return objectMapper.writeValueAsString(canonical);
        } catch (JsonProcessingException ex) {
            return null;
        }
    }

    private JsonNode parseCanonicalStateOrNull(String statePayload) {
        if (statePayload == null || statePayload.isBlank()) {
            return null;
        }
        try {
            JsonNode envelope = objectMapper.readTree(statePayload);
            if (envelope == null || !envelope.isObject()) {
                return null;
            }
            JsonNode canonical = envelope.has("state") ? envelope.get("state") : envelope;
            return canonical != null && canonical.isObject() ? canonical : null;
        } catch (JsonProcessingException ex) {
            return null;
        }
    }

    private String requestIdFromStatePayload(String statePayload) {
        if (statePayload == null || statePayload.isBlank()) {
            return null;
        }
        try {
            JsonNode envelope = objectMapper.readTree(statePayload);
            JsonNode requestId = envelope == null ? null : envelope.get("requestId");
            return requestId != null && requestId.isTextual() && !requestId.textValue().isBlank()
                    ? requestId.textValue()
                    : null;
        } catch (JsonProcessingException ignored) {
            return null;
        }
    }

    private record StatePayloadSnapshot(JsonNode canonicalState,
                                        String canonicalStateJson,
                                        String requestId,
                                        boolean requestIdPresent,
                                        DeviceStateReason stateReason) {
    }
}
