package com.casahost.backend.scenes.service;

import com.casahost.backend.automation.AutomationContext;
import com.casahost.backend.ml.data.DataEnvironment;
import com.casahost.backend.ml.data.DataEnvironmentProvider;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.dto.OwnerDeviceResponse;
import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.ControllerNode;
import com.casahost.backend.devices.entity.ControllerStatus;
import com.casahost.backend.devices.entity.DeviceCapability;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.ControllerNodeRepository;
import com.casahost.backend.devices.repository.DeviceCapabilityRepository;
import com.casahost.backend.devices.service.DeviceCapabilityValidationService;
import com.casahost.backend.execution.entity.CommandStatus;
import com.casahost.backend.execution.entity.ControllerAvailability;
import com.casahost.backend.execution.entity.ControllerOperationalState;
import com.casahost.backend.execution.entity.DeviceCommand;
import com.casahost.backend.execution.repository.ControllerOperationalStateRepository;
import com.casahost.backend.execution.repository.DeviceCommandRepository;
import com.casahost.backend.execution.repository.DeviceControllerBindingRepository;
import com.casahost.backend.execution.service.DeviceCommandCompletionService;
import com.casahost.backend.execution.service.DeviceExecutionService;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.entity.PropertyStatus;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.permissions.service.DeviceAuthorizationService;
import com.casahost.backend.scenes.dto.SceneExecutionActionResponse;
import com.casahost.backend.scenes.dto.SceneExecutionResponse;
import com.casahost.backend.scenes.dto.SceneExecutionSummaryResponse;
import com.casahost.backend.scenes.entity.Scene;
import com.casahost.backend.scenes.entity.SceneAction;
import com.casahost.backend.scenes.entity.SceneExecution;
import com.casahost.backend.scenes.entity.SceneExecutionAction;
import com.casahost.backend.scenes.repository.SceneActionRepository;
import com.casahost.backend.scenes.repository.SceneExecutionActionRepository;
import com.casahost.backend.scenes.repository.SceneExecutionRepository;
import com.casahost.backend.scenes.repository.SceneRepository;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.stereotype.Service;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

@Slf4j
@Service
@RequiredArgsConstructor
public class SceneExecutionService {

    private static final String EXECUTION_PENDING = "PENDING";
    private static final String EXECUTION_RUNNING = "RUNNING";
    private static final String EXECUTION_SUCCESS = "SUCCESS";
    private static final String EXECUTION_FAILED = "FAILED";
    private static final String EXECUTION_PARTIAL_FAILURE = "PARTIAL_FAILURE";

    private static final String ACTION_PENDING = "PENDING";
    private static final String ACTION_RUNNING = "RUNNING";
    private static final String ACTION_SUCCESS = "SUCCESS";
    private static final String ACTION_FAILED = "FAILED";
    private static final String ACTION_REJECTED = "REJECTED";
    private static final String ACTION_TIMEOUT = "TIMEOUT";
    private static final String ACTION_SKIPPED = "SKIPPED";

    private static final Duration FALLBACK_COMMAND_OBSERVATION = Duration.ofSeconds(16);
    private static final long MAX_COMMAND_OBSERVATION_MILLIS = Duration.ofSeconds(30).toMillis();

    private final SceneRepository sceneRepository;
    private final SceneActionRepository sceneActionRepository;
    private final SceneExecutionRepository sceneExecutionRepository;
    private final SceneExecutionActionRepository sceneExecutionActionRepository;
    private final ControllableDeviceRepository controllableDeviceRepository;
    private final DeviceCapabilityRepository deviceCapabilityRepository;
    private final ControllerNodeRepository controllerNodeRepository;
    private final ControllerOperationalStateRepository controllerOperationalStateRepository;
    private final DeviceControllerBindingRepository deviceControllerBindingRepository;
    private final DeviceCommandRepository deviceCommandRepository;
    private final UserRepository userRepository;
    private final DeviceExecutionService deviceExecutionService;
    private final DeviceCommandCompletionService deviceCommandCompletionService;
    private final DeviceAuthorizationService deviceAuthorizationService;
    private final DeviceCapabilityValidationService capabilityValidationService;
    private final SceneActionParameterValidationService parameterValidationService;
    private final OwnerPropertyAccessService ownerPropertyAccessService;
    private final SceneRealtimeEventService sceneRealtimeEventService;
    private final ObjectMapper objectMapper;
    private final ThreadPoolTaskExecutor sceneExecutionExecutor;
    private final TransactionTemplate sceneTransactionTemplate;

    /** Optional setter preserves the focused unit-test constructor. */
    private DataEnvironmentProvider dataEnvironmentProvider;

    @Autowired(required = false)
    void setDataEnvironmentProvider(DataEnvironmentProvider provider) {
        this.dataEnvironmentProvider = provider;
    }

    /** Optional in-memory completion bridge used by the schedule engine. */
    private SceneExecutionCompletionService sceneExecutionCompletionService;

    private final ConcurrentHashMap<Long, Boolean> submittedExecutions = new ConcurrentHashMap<>();

    @Autowired
    void setSceneExecutionCompletionService(SceneExecutionCompletionService completionService) {
        this.sceneExecutionCompletionService = completionService;
    }

    /**
     * Runs atomic preflight and creates the immutable execution snapshot.  The
     * worker is queued only after this transaction has committed.
     */
    public SceneExecutionResponse execute(Long userId, Long sceneId, String idempotencyKey) {
        return execute(userId, sceneId, idempotencyKey, AutomationContext.manualRoot());
    }

    /**
     * Internal execution entry point carrying server-generated provenance.
     * Public Owner callers continue to use the three-argument method above.
     */
    public SceneExecutionResponse execute(Long userId, Long sceneId, String idempotencyKey,
                                          AutomationContext context) {
        AutomationContext resolvedContext = context == null ? AutomationContext.manualRoot() : context;
        String key = normalizeIdempotencyKey(idempotencyKey);
        CreationResult creation;
        try {
            creation = sceneTransactionTemplate.execute(status ->
                    createOrFindInTransaction(userId, sceneId, key, resolvedContext));
        } catch (DataIntegrityViolationException race) {
            // The V15 unique index is the final concurrency guard.  The losing
            // request re-reads the winner from a new transaction and returns it.
            SceneExecutionResponse existing = findExistingResponse(userId, sceneId, key);
            if (existing != null) {
                return existing;
            }
            throw race;
        }

        if (creation == null) {
            throw new CustomException("Scene execution could not be created", HttpStatus.INTERNAL_SERVER_ERROR,
                    "SCENE_EXECUTION_CREATE_FAILED");
        }
        if (creation.created()) {
            submit(creation.executionId());
        }
        return creation.response();
    }

    public SceneExecutionResponse get(Long userId, Long executionId) {
        SceneExecutionResponse response = sceneTransactionTemplate.execute(status -> {
            SceneExecution execution = sceneExecutionRepository.findById(executionId)
                    .orElseThrow(() -> executionNotFound());
            ensureExecutionVisible(userId, execution);
            return toResponse(execution);
        });
        if (response == null) {
            throw executionNotFound();
        }
        return response;
    }

    @Transactional(readOnly = true)
    public Page<SceneExecutionSummaryResponse> list(Long userId, Long propertyId, Long sceneId,
                                                    String status, int page, int limit) {
        List<Long> authorizedPropertyIds = ownerPropertyAccessService.getAuthorizedPropertiesForOwner(userId).stream()
                .map(Property::getId)
                .toList();
        if (authorizedPropertyIds.isEmpty()
                || (propertyId != null && !authorizedPropertyIds.contains(propertyId))) {
            return Page.empty();
        }

        String normalizedStatus = status == null || status.isBlank() ? null : status.trim().toUpperCase();
        if (normalizedStatus != null && !Set.of(EXECUTION_PENDING, EXECUTION_RUNNING, EXECUTION_SUCCESS,
                EXECUTION_FAILED, EXECUTION_PARTIAL_FAILURE).contains(normalizedStatus)) {
            throw new CustomException("Unsupported scene execution status", HttpStatus.BAD_REQUEST,
                    "INVALID_SCENE_EXECUTION_STATUS");
        }

        int safePage = Math.max(0, page);
        int safeLimit = Math.min(Math.max(1, limit), 100);
        Pageable pageable = PageRequest.of(safePage, safeLimit,
                Sort.by(Sort.Direction.DESC, "requestedAt").and(Sort.by(Sort.Direction.DESC, "id")));
        Page<SceneExecution> executions = sceneExecutionRepository.findVisibleHistory(authorizedPropertyIds, propertyId,
                sceneId, normalizedStatus, pageable);
        List<Long> executionIds = executions.getContent().stream().map(SceneExecution::getId).toList();
        Map<Long, ActionCounts> counts = executionIds.isEmpty() ? Map.of()
                : sceneExecutionActionRepository.countBySceneExecutionIdIn(executionIds).stream()
                .collect(java.util.stream.Collectors.toMap(row -> (Long) row[0],
                        row -> new ActionCounts(((Number) row[1]).intValue(), ((Number) row[2]).intValue(),
                                ((Number) row[3]).intValue())));
        return executions.map(execution -> toSummaryResponse(execution,
                counts.getOrDefault(execution.getId(), new ActionCounts(0, 0, 0))));
    }

    private CreationResult createOrFindInTransaction(Long userId, Long sceneId, String idempotencyKey,
                                                      AutomationContext context) {
        Scene scene = sceneRepository.findActiveById(sceneId)
                .orElseThrow(() -> sceneNotFound());
        if (!scene.isActive()) {
            throw sceneNotFound();
        }
        Property property = authorizedSceneProperty(userId, scene);

        Optional<SceneExecution> existing = sceneExecutionRepository
                .findBySceneAndRequesterAndIdempotencyKey(sceneId, userId, idempotencyKey);
        if (existing.isPresent()) {
            return new CreationResult(existing.get().getId(), false, toResponse(existing.get()));
        }

        User actor = userRepository.findById(userId)
                .orElseThrow(() -> new CustomException("Authenticated owner was not found", HttpStatus.UNAUTHORIZED,
                        "USER_NOT_FOUND"));

        List<SceneAction> enabledActions = sceneActionRepository
                .findBySceneIdOrderByExecutionOrderAsc(sceneId).stream()
                .filter(SceneAction::isEnabled)
                .sorted(Comparator.comparing(SceneAction::getExecutionOrder))
                .toList();

        // Every action is validated before the first execution row/command is
        // created.  A failure exits this transaction with zero commands.
        List<PreflightAction> validated = new ArrayList<>(enabledActions.size());
        for (SceneAction action : enabledActions) {
            validated.add(preflightAction(userId, property, action));
        }

        Instant now = Instant.now();
        SceneExecution execution = SceneExecution.builder()
                .scene(scene)
                .property(property)
                .requestedBy(actor)
                .idempotencyKey(idempotencyKey)
                .status(EXECUTION_PENDING)
                .requestedAt(now)
                .createdAt(now)
                .updatedAt(now)
                .originType(context.originType())
                .causalChainId(context.causalChainId())
                .automationDepth(context.automationDepth())
                .originScheduleRunId(context.originScheduleRunId())
                .originRuleExecutionId(context.originRuleExecutionId())
                .dataEnvironment(dataEnvironment())
                .build();

        for (PreflightAction action : validated) {
            SceneExecutionAction snapshot = SceneExecutionAction.builder()
                    .sceneExecution(execution)
                    .sceneAction(action.sceneAction())
                    .controllableDevice(action.device())
                    .deviceKey(action.device().getDeviceKey())
                    .deviceDisplayName(action.device().getDisplayName())
                    .capabilityCode(action.capability().name())
                    .parametersJson(action.parametersJson())
                    .executionOrder(action.sceneAction().getExecutionOrder())
                    .status(ACTION_PENDING)
                    .build();
            execution.getActions().add(snapshot);
        }

        SceneExecution saved = sceneExecutionRepository.saveAndFlush(execution);
        sceneRealtimeEventService.emitAfterCommit(saved);
        return new CreationResult(saved.getId(), true, toResponse(saved));
    }

    private DataEnvironment dataEnvironment() {
        return dataEnvironmentProvider == null ? DataEnvironment.UNKNOWN : dataEnvironmentProvider.current();
    }

    private PreflightAction preflightAction(Long userId, Property property, SceneAction action) {
        if (action.getControllableDevice() == null || action.getControllableDevice().getId() == null) {
            throw preflightFailure("Scene action device does not exist", "SCENE_DEVICE_NOT_FOUND");
        }

        Long deviceId = action.getControllableDevice().getId();
        ControllableDevice device = controllableDeviceRepository.findById(deviceId)
                .orElseThrow(() -> preflightFailure("Scene action device does not exist", "SCENE_DEVICE_NOT_FOUND"));
        if (!Objects.equals(device.getPropertyId(), property.getId())) {
            throw preflightFailure("Scene action device belongs to another property", "SCENE_DEVICE_PROPERTY_MISMATCH");
        }
        if (device.getConfigurationStatus() != ConfigurationStatus.ACTIVE) {
            throw preflightFailure("Scene action device is inactive", "SCENE_DEVICE_INACTIVE");
        }

        CapabilityCode capabilityCode = action.getCapabilityCode();
        if (capabilityCode == null) {
            throw preflightFailure("Scene action capability is missing", "UNSUPPORTED_CAPABILITY");
        }
        capabilityValidationService.validateCapabilityForDeviceType(device.getDeviceType(), capabilityCode);
        DeviceCapability capability = deviceCapabilityRepository
                .findByControllableDeviceIdAndCapabilityCode(deviceId, capabilityCode)
                .orElseThrow(() -> preflightFailure("Device capability is no longer available", "DEVICE_CAPABILITY_NOT_FOUND"));
        capabilityValidationService.validateCapabilityMetadata(capabilityCode, capability.getValueType(),
                capability.getMinValue(), capability.getMaxValue(), capability.getAllowedValuesJson());

        JsonNode suppliedParameters;
        try {
            suppliedParameters = action.getParametersJson() == null
                    ? null : objectMapper.readTree(action.getParametersJson());
        } catch (JsonProcessingException ex) {
            throw preflightFailure("Persisted scene parameters are malformed", "INVALID_SCENE_PARAMETERS");
        }
        JsonNode normalizedParameters = parameterValidationService
                .normalizeAndValidate(capabilityCode, capability, suppliedParameters);

        OwnerDeviceResponse authorization;
        try {
            authorization = deviceExecutionAuthorization(userId, deviceId, capabilityCode.name());
        } catch (CustomException ex) {
            throw new CustomException("Scene action is not authorized for this owner", HttpStatus.FORBIDDEN,
                    "SCENE_ACTION_UNAUTHORIZED");
        }
        if (!Boolean.TRUE.equals(authorization.getCanView())
                || !Boolean.TRUE.equals(authorization.getCanControl())
                || authorization.getAllowedCommands() == null
                || !authorization.getAllowedCommands().contains(capabilityCode.name())) {
            throw new CustomException("Scene action is not authorized for this owner", HttpStatus.FORBIDDEN,
                    "SCENE_ACTION_UNAUTHORIZED");
        }

        validateControllerReady(device, property);
        return new PreflightAction(action, device, capabilityCode, writeParameters(normalizedParameters));
    }

    private OwnerDeviceResponse deviceExecutionAuthorization(Long userId, Long deviceId, String requestedCommand) {
        // Scene preflight only needs the control decision for this action.
        // The full owner-device projection loads every device in the property
        // and repeatedly rechecks the same memberships; use the source-scoped
        // resolver so a multi-action Scene does not pay that remote DB cost
        // once per action.
        return deviceAuthorizationService.resolveOwnerDeviceCommandDetail(userId, deviceId, requestedCommand);
    }

    private void validateControllerReady(ControllableDevice device, Property property) {
        if (device.getControllerNodeId() == null) {
            throw preflightFailure("Device controller is not assigned", "CONTROLLER_NOT_READY");
        }
        ControllerNode node = controllerNodeRepository.findById(device.getControllerNodeId())
                .orElseThrow(() -> preflightFailure("Device controller is not assigned", "CONTROLLER_NOT_READY"));
        if (!Objects.equals(node.getPropertyId(), property.getId())
                || node.getStatus() != ControllerStatus.ACTIVE) {
            throw preflightFailure("Device controller is not ready", "CONTROLLER_NOT_READY");
        }
        if (deviceControllerBindingRepository.findByControllableDeviceId(device.getId()).isEmpty()) {
            throw preflightFailure("Device hardware binding is missing", "DEVICE_BINDING_MISSING");
        }
        ControllerOperationalState state = controllerOperationalStateRepository
                .findByControllerNodeId(node.getId()).orElse(null);
        if (state == null || state.getAvailabilityStatus() != ControllerAvailability.ONLINE
                || state.getLastSeenAt() == null
                || state.getAppliedConfigurationVersion() == null
                || !state.getAppliedConfigurationVersion().equals(node.getConfigurationVersion())) {
            throw preflightFailure("Device controller is not ready", "CONTROLLER_NOT_READY");
        }
    }

    private Property authorizedSceneProperty(Long userId, Scene scene) {
        if (scene.getProperty() == null || scene.getProperty().getStatus() != PropertyStatus.ACTIVE) {
            throw sceneNotFound();
        }
        try {
            return ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, scene.getProperty().getId());
        } catch (CustomException ex) {
            if (ex.getStatus() == HttpStatus.NOT_FOUND) {
                throw sceneNotFound();
            }
            throw ex;
        }
    }

    private void ensureExecutionVisible(Long userId, SceneExecution execution) {
        try {
            ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, execution.getProperty().getId());
        } catch (CustomException ex) {
            if (ex.getStatus() == HttpStatus.NOT_FOUND) {
                throw executionNotFound();
            }
            throw ex;
        }
    }

    private void submit(Long executionId) {
        // A caller such as the Assistant can already own the transaction.
        // In that case TransactionTemplate joins it; the row is not visible
        // to the worker until the outer turn commits.
        if (TransactionSynchronizationManager.isActualTransactionActive()
                && TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() { submitCommitted(executionId); }
            });
            return;
        }
        submitCommitted(executionId);
    }

    private void submitCommitted(Long executionId) {
        if (submittedExecutions.putIfAbsent(executionId, Boolean.TRUE) != null) {
            return;
        }
        try {
            sceneExecutionExecutor.execute(() -> runExecution(executionId));
        } catch (RuntimeException ex) {
            submittedExecutions.remove(executionId);
            log.error("Scene execution {} was rejected by the bounded executor", executionId, ex);
            failExecutionUnexpected(executionId, "SCENE_EXECUTOR_REJECTED", "Scene execution queue is full");
        }
    }

    private void runExecution(Long executionId) {
        try {
            ExecutionPlan plan = loadPlan(executionId);
            if (plan == null || isTerminalExecution(plan.status())) {
                return;
            }
            if (!markExecutionRunning(executionId)) {
                return;
            }

            boolean priorSuccess = false;
            for (int index = 0; index < plan.actions().size(); index++) {
                ActionPlan action = plan.actions().get(index);
                if (ACTION_SKIPPED.equals(action.status())) {
                    continue;
                }
                if (ACTION_SUCCESS.equals(action.status())) {
                    priorSuccess = true;
                    continue;
                }
                if (!markActionRunning(action.id())) {
                    continue;
                }

                ActionOutcome outcome = executeAction(plan.actorId(), plan.execution(), action);
                persistActionOutcome(action.id(), outcome);
                if (ACTION_SUCCESS.equals(outcome.status())) {
                    priorSuccess = true;
                    continue;
                }

                skipRemaining(plan.actions(), index + 1);
                finishExecution(executionId, priorSuccess ? EXECUTION_PARTIAL_FAILURE : EXECUTION_FAILED,
                        outcome.failureCode(), outcome.failureMessage());
                return;
            }
            finishExecution(executionId, EXECUTION_SUCCESS, null, null);
        } catch (Throwable ex) {
            log.error("Unexpected scene execution failure for {}", executionId, ex);
            failExecutionUnexpected(executionId, "SCENE_EXECUTION_ERROR", "Scene execution failed unexpectedly");
        } finally {
            submittedExecutions.remove(executionId);
        }
    }

    private ExecutionPlan loadPlan(Long executionId) {
        return sceneTransactionTemplate.execute(status -> {
            SceneExecution execution = sceneExecutionRepository.findById(executionId).orElse(null);
            if (execution == null) {
                return null;
            }
            List<ActionPlan> actions = sceneExecutionActionRepository
                    .findBySceneExecutionIdOrderByExecutionOrderAsc(executionId).stream()
                    .sorted(Comparator.comparing(SceneExecutionAction::getExecutionOrder))
                    .map(action -> new ActionPlan(action.getId(), action.getControllableDevice().getId(),
                            action.getCapabilityCode(), action.getParametersJson(), action.getExecutionOrder(), action.getStatus()))
                    .toList();
            Long actorId = execution.getRequestedBy() == null ? null : execution.getRequestedBy().getId();
            return new ExecutionPlan(executionId, execution, execution.getStatus(), actorId, actions);
        });
    }

    private boolean markExecutionRunning(Long executionId) {
        Boolean changed = sceneTransactionTemplate.execute(status -> {
            SceneExecution execution = sceneExecutionRepository.findById(executionId).orElse(null);
            if (execution == null || !EXECUTION_PENDING.equals(execution.getStatus())) {
                return false;
            }
            execution.setStatus(EXECUTION_RUNNING);
            execution.setStartedAt(Instant.now());
            execution.setUpdatedAt(Instant.now());
            sceneExecutionRepository.save(execution);
            sceneRealtimeEventService.emitAfterCommit(execution);
            return true;
        });
        return Boolean.TRUE.equals(changed);
    }

    private boolean markActionRunning(Long actionId) {
        Boolean changed = sceneTransactionTemplate.execute(status -> {
            SceneExecutionAction action = sceneExecutionActionRepository.findById(actionId).orElse(null);
            if (action == null || !ACTION_PENDING.equals(action.getStatus())) {
                return false;
            }
            action.setStatus(ACTION_RUNNING);
            action.setStartedAt(Instant.now());
            sceneExecutionActionRepository.save(action);
            sceneRealtimeEventService.emitAfterCommit(action.getSceneExecution());
            return true;
        });
        return Boolean.TRUE.equals(changed);
    }

    private ActionOutcome executeAction(Long actorId, SceneExecution sceneExecution, ActionPlan action) {
        String requestId = null;
        try {
            Map<String, Object> command = deviceExecutionService.executeOwnerCommand(
                    actorId, action.deviceId(), action.capabilityCode(), action.parametersJson(), sceneExecution);
            Object rawRequestId = command == null ? null : command.get("requestId");
            requestId = rawRequestId instanceof String value && !value.isBlank() ? value : null;
            if (requestId == null) {
                return new ActionOutcome(ACTION_FAILED, "COMMAND_REQUEST_ID_MISSING",
                        "Device execution did not return a requestId", null);
            }

            DeviceCommand deviceCommand = linkDeviceCommand(action.id(), requestId, sceneExecution);
            if (deviceCommand == null) {
                return new ActionOutcome(ACTION_FAILED, "COMMAND_NOT_FOUND",
                        "Created device command could not be loaded", requestId);
            }

            Duration observationTimeout = commandObservationTimeout(deviceCommand.getExpiresAt());
            CompletableFuture<CommandStatus> completion = deviceCommandCompletionService
                    .awaitTerminalStatus(requestId, observationTimeout).toCompletableFuture();
            CommandStatus terminalStatus;
            try {
                terminalStatus = completion.get(observationTimeout.toMillis() + 250, TimeUnit.MILLISECONDS);
            } catch (ExecutionException ex) {
                Throwable cause = ex.getCause();
                if (cause instanceof TimeoutException) {
                    return new ActionOutcome(ACTION_FAILED, "COMMAND_OBSERVATION_TIMEOUT",
                            "Observation window expired before the device command became terminal", requestId);
                }
                return new ActionOutcome(ACTION_FAILED, "COMMAND_COMPLETION_FAILED",
                        "Device command completion could not be observed", requestId);
            } catch (TimeoutException ex) {
                return new ActionOutcome(ACTION_FAILED, "COMMAND_OBSERVATION_TIMEOUT",
                        "Observation window expired before the device command became terminal", requestId);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                return new ActionOutcome(ACTION_FAILED, "SCENE_EXECUTION_INTERRUPTED",
                        "Scene execution was interrupted", requestId);
            }

            // SUCCESS is already authoritative in the completion signal.  Do
            // not pay for another remote command read on the common path;
            // failure details are only needed when a terminal failure needs
            // to be surfaced to the Scene action.
            CommandDetails details = terminalStatus == CommandStatus.SUCCESS
                    ? null : readCommandDetails(requestId);
            String failureCode = details != null ? details.failureCode() : null;
            String failureMessage = details != null ? details.failureMessage() : null;
            return switch (terminalStatus) {
                case SUCCESS -> new ActionOutcome(ACTION_SUCCESS, null, null, requestId);
                case FAILED -> new ActionOutcome(ACTION_FAILED, fallbackFailureCode(failureCode, "COMMAND_FAILED"),
                        failureMessage, requestId);
                case REJECTED -> new ActionOutcome(ACTION_REJECTED, fallbackFailureCode(failureCode, "COMMAND_REJECTED"),
                        failureMessage, requestId);
                case TIMEOUT -> new ActionOutcome(ACTION_TIMEOUT, fallbackFailureCode(failureCode, "COMMAND_TIMEOUT"),
                        failureMessage, requestId);
                case PENDING, SENT -> new ActionOutcome(ACTION_FAILED, "COMMAND_NON_TERMINAL",
                        "Device command completion returned a non-terminal status", requestId);
            };
        } catch (SecurityException ex) {
            return new ActionOutcome(ACTION_FAILED, "SCENE_RUNTIME_UNAUTHORIZED", safeMessage(ex), requestId);
        } catch (CustomException ex) {
            return new ActionOutcome(ACTION_FAILED, fallbackFailureCode(ex.getError(), "SCENE_ACTION_FAILED"),
                    safeMessage(ex), requestId);
        } catch (IllegalArgumentException | IllegalStateException ex) {
            return new ActionOutcome(ACTION_FAILED, "SCENE_ACTION_FAILED", safeMessage(ex), requestId);
        } catch (CompletionException ex) {
            return new ActionOutcome(ACTION_FAILED, "COMMAND_COMPLETION_FAILED", safeMessage(ex), requestId);
        }
    }

    private DeviceCommand linkDeviceCommand(Long actionId, String requestId, SceneExecution execution) {
        return sceneTransactionTemplate.execute(status -> {
            SceneExecutionAction action = sceneExecutionActionRepository.findById(actionId).orElse(null);
            DeviceCommand command = deviceCommandRepository.findByRequestId(requestId).orElse(null);
            if (action == null || command == null) {
                return null;
            }
            if (execution == null || execution.getId() == null) {
                return null;
            }
            if (command.getSceneExecution() == null) {
                // Keep the direct command lineage populated even for a command
                // created by an older/internal caller that did not pass the
                // Scene context through its initial builder.
                command.setSceneExecution(execution);
                deviceCommandRepository.save(command);
            } else if (!Objects.equals(command.getSceneExecution().getId(), execution.getId())) {
                // Never attach a command to a different Scene execution.
                return null;
            }
            action.setDeviceCommand(command);
            sceneExecutionActionRepository.save(action);
            sceneRealtimeEventService.emitAfterCommit(execution);
            return command;
        });
    }

    private CommandDetails readCommandDetails(String requestId) {
        return sceneTransactionTemplate.execute(status -> deviceCommandRepository.findByRequestId(requestId)
                .map(command -> new CommandDetails(command.getStatus(), command.getFailureCode(), command.getFailureMessage()))
                .orElse(null));
    }

    private void persistActionOutcome(Long actionId, ActionOutcome outcome) {
        sceneTransactionTemplate.executeWithoutResult(status -> {
            SceneExecutionAction action = sceneExecutionActionRepository.findById(actionId).orElse(null);
            if (action == null) {
                return;
            }
            action.setStatus(outcome.status());
            action.setFailureCode(truncate(outcome.failureCode(), 50));
            action.setFailureMessage(truncate(outcome.failureMessage(), 500));
            action.setCompletedAt(Instant.now());
            sceneExecutionActionRepository.save(action);
            sceneRealtimeEventService.emitAfterCommit(action.getSceneExecution());
        });
    }

    private void skipRemaining(List<ActionPlan> actions, int fromIndex) {
        List<Long> remaining = actions.subList(Math.min(fromIndex, actions.size()), actions.size()).stream()
                .map(ActionPlan::id).toList();
        sceneTransactionTemplate.executeWithoutResult(status -> {
            SceneExecution execution = null;
            for (Long actionId : remaining) {
                SceneExecutionAction action = sceneExecutionActionRepository.findById(actionId).orElse(null);
                if (action != null && ACTION_PENDING.equals(action.getStatus())) {
                    action.setStatus(ACTION_SKIPPED);
                    sceneExecutionActionRepository.save(action);
                    execution = action.getSceneExecution();
                }
            }
            if (execution != null) {
                sceneRealtimeEventService.emitAfterCommit(execution);
            }
        });
    }

    private void finishExecution(Long executionId, String finalStatus, String failureCode, String failureMessage) {
        sceneTransactionTemplate.executeWithoutResult(status -> {
            SceneExecution execution = sceneExecutionRepository.findById(executionId).orElse(null);
            if (execution == null || isTerminalExecution(execution.getStatus())) {
                return;
            }
            execution.setStatus(finalStatus);
            execution.setFailureCode(truncate(failureCode, 50));
            execution.setFailureMessage(truncate(failureMessage, 500));
            execution.setCompletedAt(Instant.now());
            execution.setUpdatedAt(Instant.now());
            sceneExecutionRepository.save(execution);
            sceneRealtimeEventService.emitAfterCommit(execution);
            if (sceneExecutionCompletionService != null) {
                sceneExecutionCompletionService.notifyTerminalAfterCommit(executionId, finalStatus);
            }
        });
    }

    private void failExecutionUnexpected(Long executionId, String failureCode, String failureMessage) {
        sceneTransactionTemplate.executeWithoutResult(status -> {
            SceneExecution execution = sceneExecutionRepository.findById(executionId).orElse(null);
            if (execution == null || isTerminalExecution(execution.getStatus())) {
                return;
            }
            List<SceneExecutionAction> actions = sceneExecutionActionRepository
                    .findBySceneExecutionIdOrderByExecutionOrderAsc(executionId);
            boolean hadSuccess = false;
            for (SceneExecutionAction action : actions) {
                if (ACTION_SUCCESS.equals(action.getStatus())) {
                    hadSuccess = true;
                } else if (ACTION_RUNNING.equals(action.getStatus())) {
                    action.setStatus(ACTION_FAILED);
                    action.setFailureCode(truncate(failureCode, 50));
                    action.setFailureMessage(truncate(failureMessage, 500));
                    action.setCompletedAt(Instant.now());
                    sceneExecutionActionRepository.save(action);
                } else if (ACTION_PENDING.equals(action.getStatus())) {
                    action.setStatus(ACTION_SKIPPED);
                    sceneExecutionActionRepository.save(action);
                }
            }
            execution.setStatus(hadSuccess ? EXECUTION_PARTIAL_FAILURE : EXECUTION_FAILED);
            execution.setFailureCode(truncate(failureCode, 50));
            execution.setFailureMessage(truncate(failureMessage, 500));
            execution.setCompletedAt(Instant.now());
            execution.setUpdatedAt(Instant.now());
            sceneExecutionRepository.save(execution);
            sceneRealtimeEventService.emitAfterCommit(execution);
            if (sceneExecutionCompletionService != null) {
                sceneExecutionCompletionService.notifyTerminalAfterCommit(executionId, execution.getStatus());
            }
        });
    }

    private SceneExecutionResponse findExistingResponse(Long userId, Long sceneId, String idempotencyKey) {
        return sceneTransactionTemplate.execute(status -> sceneExecutionRepository
                .findBySceneAndRequesterAndIdempotencyKey(sceneId, userId, idempotencyKey)
                .map(existing -> {
                    ensureExecutionVisible(userId, existing);
                    return toResponse(existing);
                }).orElse(null));
    }

    private SceneExecutionResponse toResponse(SceneExecution execution) {
        List<SceneExecutionAction> actions = sceneExecutionActionRepository
                .findBySceneExecutionIdOrderByExecutionOrderAsc(execution.getId()).stream()
                .sorted(Comparator.comparing(SceneExecutionAction::getExecutionOrder))
                .toList();

        int completed = (int) actions.stream().filter(action -> isTerminalAction(action.getStatus())).count();
        int failed = (int) actions.stream().filter(action -> isFailedAction(action.getStatus())).count();
        List<SceneExecutionActionResponse> actionResponses = actions.stream().map(this::toActionResponse).toList();
        return SceneExecutionResponse.builder()
                .executionId(execution.getId())
                .sceneId(execution.getScene().getId())
                .sceneName(execution.getScene().getName())
                .propertyId(execution.getProperty().getId())
                .requestedByUserId(execution.getRequestedBy().getId())
                .status(execution.getStatus())
                .totalActions(actions.size())
                .completedActions(completed)
                .failedActions(failed)
                .startedAt(execution.getStartedAt())
                .completedAt(execution.getCompletedAt())
                .failureCode(execution.getFailureCode())
                .failureMessage(execution.getFailureMessage())
                .actions(actionResponses)
                .build();
    }

    private SceneExecutionSummaryResponse toSummaryResponse(SceneExecution execution, ActionCounts counts) {
        User actor = execution.getRequestedBy();
        String displayName = actor == null ? null : java.util.stream.Stream.of(actor.getFirstName(), actor.getLastName())
                .filter(value -> value != null && !value.isBlank())
                .map(String::trim)
                .collect(java.util.stream.Collectors.joining(" "));
        if (displayName != null && displayName.isBlank()) {
            displayName = null;
        }
        return SceneExecutionSummaryResponse.builder()
                .executionId(execution.getId())
                .sceneId(execution.getScene().getId())
                .sceneName(execution.getScene().getName())
                .propertyId(execution.getProperty().getId())
                .status(execution.getStatus())
                .totalActions(counts.total())
                .completedActions(counts.completed())
                .failedActions(counts.failed())
                .requestedByUserId(actor == null ? null : actor.getId())
                .requestedByDisplayName(displayName)
                .startedAt(execution.getStartedAt())
                .completedAt(execution.getCompletedAt())
                .failureCode(execution.getFailureCode())
                .build();
    }

    private SceneExecutionActionResponse toActionResponse(SceneExecutionAction action) {
        ControllableDevice device = action.getControllableDevice();
        JsonNode parameters;
        try {
            parameters = objectMapper.readTree(action.getParametersJson());
        } catch (JsonProcessingException ex) {
            parameters = objectMapper.createObjectNode();
        }
        return SceneExecutionActionResponse.builder()
                .executionActionId(action.getId())
                .deviceId(device.getId())
                .deviceKey(action.getDeviceKey())
                .deviceDisplayName(action.getDeviceDisplayName())
                .deviceType(device.getDeviceType() == null ? null : device.getDeviceType().name())
                .roomId(device.getRoomId())
                .capabilityCode(action.getCapabilityCode())
                .parameters(parameters)
                .executionOrder(action.getExecutionOrder())
                .status(action.getStatus())
                .requestId(action.getDeviceCommand() == null ? null : action.getDeviceCommand().getRequestId())
                .failureCode(action.getFailureCode())
                .startedAt(action.getStartedAt())
                .completedAt(action.getCompletedAt())
                .build();
    }

    private Duration commandObservationTimeout(Instant expiresAt) {
        if (expiresAt == null) {
            return FALLBACK_COMMAND_OBSERVATION;
        }
        long remaining = Duration.between(Instant.now(), expiresAt).toMillis();
        if (remaining <= 0) {
            return Duration.ofMillis(1);
        }
        long boundedRemaining = Math.min(remaining, MAX_COMMAND_OBSERVATION_MILLIS - 1000);
        return Duration.ofMillis(Math.max(1, boundedRemaining + 1000));
    }

    private String normalizeIdempotencyKey(String key) {
        if (key == null || key.isBlank()) {
            throw new CustomException("Idempotency-Key header is required", HttpStatus.BAD_REQUEST,
                    "IDEMPOTENCY_KEY_REQUIRED");
        }
        String normalized = key.trim();
        if (normalized.length() > 128) {
            throw new CustomException("Idempotency-Key must be at most 128 characters", HttpStatus.BAD_REQUEST,
                    "IDEMPOTENCY_KEY_INVALID");
        }
        return normalized;
    }

    private String writeParameters(JsonNode parameters) {
        try {
            return objectMapper.writeValueAsString(parameters);
        } catch (JsonProcessingException ex) {
            throw preflightFailure("Scene action parameters could not be serialized", "INVALID_SCENE_PARAMETERS");
        }
    }

    private static String fallbackFailureCode(String code, String fallback) {
        return code == null || code.isBlank() ? fallback : code;
    }

    private static String safeMessage(Throwable ex) {
        return ex.getMessage() == null || ex.getMessage().isBlank() ? "Scene action failed" : ex.getMessage();
    }

    private static String truncate(String value, int max) {
        if (value == null) {
            return null;
        }
        return value.length() <= max ? value : value.substring(0, max);
    }

    private static boolean isTerminalExecution(String status) {
        return EXECUTION_SUCCESS.equals(status) || EXECUTION_FAILED.equals(status)
                || EXECUTION_PARTIAL_FAILURE.equals(status);
    }

    private static boolean isTerminalAction(String status) {
        return ACTION_SUCCESS.equals(status) || ACTION_FAILED.equals(status)
                || ACTION_REJECTED.equals(status) || ACTION_TIMEOUT.equals(status);
    }

    private static boolean isFailedAction(String status) {
        return ACTION_FAILED.equals(status) || ACTION_REJECTED.equals(status) || ACTION_TIMEOUT.equals(status);
    }

    private CustomException sceneNotFound() {
        return new CustomException("Scene not found", HttpStatus.NOT_FOUND, "SCENE_NOT_FOUND");
    }

    private CustomException executionNotFound() {
        return new CustomException("Scene execution not found", HttpStatus.NOT_FOUND, "SCENE_EXECUTION_NOT_FOUND");
    }

    private CustomException preflightFailure(String message, String code) {
        return new CustomException(message, HttpStatus.UNPROCESSABLE_ENTITY, code);
    }

    private record CreationResult(Long executionId, boolean created, SceneExecutionResponse response) {
    }

    private record PreflightAction(SceneAction sceneAction, ControllableDevice device,
                                   CapabilityCode capability, String parametersJson) {
    }

    private record ExecutionPlan(Long executionId, SceneExecution execution, String status, Long actorId,
                                 List<ActionPlan> actions) {
    }

    private record ActionPlan(Long id, Long deviceId, String capabilityCode, String parametersJson,
                              Integer executionOrder, String status) {
    }

    private record ActionOutcome(String status, String failureCode, String failureMessage, String requestId) {
    }

    private record CommandDetails(CommandStatus status, String failureCode, String failureMessage) {
    }

    private record ActionCounts(int total, int completed, int failed) {
    }
}
