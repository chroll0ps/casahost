package com.casahost.backend.rules.service;

import com.casahost.backend.automation.AutomationContext;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.scenes.dto.SceneExecutionResponse;
import com.casahost.backend.scenes.entity.SceneExecution;
import com.casahost.backend.scenes.service.SceneExecutionCompletionService;
import com.casahost.backend.scenes.service.SceneExecutionService;
import com.casahost.backend.rules.entity.Rule;
import com.casahost.backend.rules.entity.RuleExecution;
import com.casahost.backend.rules.entity.RuleExecutionStatus;
import com.casahost.backend.rules.repository.RuleExecutionRepository;
import com.casahost.backend.scenes.repository.SceneExecutionRepository;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;

/** Dispatches durable Rule claims through SceneExecutionService and reconciles them after restart. */
@Slf4j
@Service
@RequiredArgsConstructor
public class RuleExecutionCoordinator {

    private final RuleExecutionRepository ruleExecutionRepository;
    private final SceneExecutionRepository sceneExecutionRepository;
    private final ControllableDeviceRepository controllableDeviceRepository;
    private final SceneExecutionService sceneExecutionService;
    private final SceneExecutionCompletionService sceneExecutionCompletionService;
    private final ObjectMapper objectMapper;
    @Qualifier("ruleTransactionTemplate")
    private final TransactionTemplate ruleTransactionTemplate;
    @Qualifier("ruleEvaluationExecutor")
    private final ThreadPoolTaskExecutor ruleEvaluationExecutor;
    private RuleRealtimeEventService ruleRealtimeEventService;

    @Autowired(required = false)
    public void setRuleRealtimeEventService(RuleRealtimeEventService service) {
        this.ruleRealtimeEventService = service;
    }

    private final ConcurrentHashMap<Long, Boolean> observedExecutions = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<Long, Boolean> dispatchedExecutions = new ConcurrentHashMap<>();

    /** Called after a Rule claim transaction commits. */
    public void dispatch(RuleTriggerClaim claim) {
        if (claim == null || claim.ruleExecutionId() == null
                || dispatchedExecutions.putIfAbsent(claim.ruleExecutionId(), Boolean.TRUE) != null) {
            return;
        }
        try {
            if (!markTriggered(claim)) {
                return;
            }

            SceneExecutionResponse response = sceneExecutionService.execute(
                    claim.actorId(), claim.sceneId(), claim.idempotencyKey(),
                    AutomationContext.rule(claim.ruleExecutionId(), claim.causalChainId(),
                            claim.automationDepth(), claim.parentRuleExecutionId()));
            if (response == null || response.getExecutionId() == null) {
                markFailed(claim.ruleExecutionId(), "SCENE_EXECUTION_CREATE_FAILED",
                        "The Rule scene could not be started");
                return;
            }

            if (!linkSceneExecution(claim.ruleExecutionId(), response.getExecutionId())) {
                // Missing links remain recoverable; integrity conflicts are
                // marked FAILED by the short link transaction.
                return;
            }
            observeCompletion(claim.ruleExecutionId(), response.getExecutionId());
        } catch (RuntimeException failure) {
            markFailed(claim.ruleExecutionId(), failureCode(failure), safeMessage(failure));
        } finally {
            dispatchedExecutions.remove(claim.ruleExecutionId());
        }
    }

    /** Short transaction immediately before the physical Scene dispatch. */
    private boolean markTriggered(RuleTriggerClaim claim) {
        Boolean accepted = ruleTransactionTemplate.execute(status -> {
            RuleExecution execution = ruleExecutionRepository.findById(claim.ruleExecutionId()).orElse(null);
            if (execution == null || isTerminal(execution.getStatus())) {
                return false;
            }

            Rule rule = execution.getRule();
            if (rule == null || !rule.isEnabled() || rule.getDeletedAt() != null
                    || rule.getProperty() == null || rule.getScene() == null
                    || rule.getScene().getProperty() == null
                    || claim.sourceDeviceId() == null || rule.getSourceDevice() == null
                    || !Objects.equals(rule.getSourceDevice().getId(), claim.sourceDeviceId())
                    || !Objects.equals(rule.getVersion(), claim.ruleVersion())
                    || !Objects.equals(rule.getScene().getId(), claim.sceneId())
                    || !Objects.equals(rule.getScene().getProperty().getId(), rule.getProperty().getId())
                    || !Objects.equals(rule.getProperty().getId(), execution.getProperty().getId())) {
                failInTransaction(execution, "RULE_NO_LONGER_ACTIVE",
                        "The Rule was disabled or changed before dispatch");
                return false;
            }

            var sourceDevice = controllableDeviceRepository.findById(claim.sourceDeviceId()).orElse(null);
            if (sourceDevice == null || sourceDevice.getConfigurationStatus() != ConfigurationStatus.ACTIVE
                    || !Objects.equals(sourceDevice.getPropertyId(), execution.getProperty().getId())) {
                failInTransaction(execution, "RULE_SOURCE_DEVICE_INVALID",
                        "The Rule source device is no longer active");
                return false;
            }

            if (execution.getStatus() == RuleExecutionStatus.CLAIMED) {
                execution.setStatus(RuleExecutionStatus.TRIGGERED);
                execution.setStartedAt(Instant.now());
                execution.setUpdatedAt(Instant.now());
                ruleExecutionRepository.save(execution);
                if (ruleRealtimeEventService != null) ruleRealtimeEventService.emitRuleExecutionAfterCommit(execution);
            }
            return true;
        });
        return Boolean.TRUE.equals(accepted);
    }

    private boolean linkSceneExecution(Long ruleExecutionId, Long sceneExecutionId) {
        Boolean linked = ruleTransactionTemplate.execute(status -> {
            RuleExecution execution = ruleExecutionRepository.findById(ruleExecutionId).orElse(null);
            SceneExecution sceneExecution = sceneExecutionRepository.findById(sceneExecutionId).orElse(null);
            if (execution == null || sceneExecution == null || isTerminal(execution.getStatus())) {
                return false;
            }
            if (execution.getSceneExecution() == null) {
                execution.setSceneExecution(sceneExecution);
                execution.setStatus(RuleExecutionStatus.TRIGGERED);
                execution.setUpdatedAt(Instant.now());
                ruleExecutionRepository.save(execution);
                if (ruleRealtimeEventService != null) ruleRealtimeEventService.emitRuleExecutionAfterCommit(execution);
            } else if (!Objects.equals(execution.getSceneExecution().getId(), sceneExecutionId)) {
                // Never relink a durable claim to a different physical
                // execution during a retry or restart recovery pass.
                failInTransaction(execution, "SCENE_EXECUTION_LINK_CONFLICT",
                        "The Rule claim was already linked to another Scene execution");
                return false;
            }
            return true;
        });
        return Boolean.TRUE.equals(linked);
    }

    private void observeCompletion(Long ruleExecutionId, Long sceneExecutionId) {
        if (observedExecutions.putIfAbsent(ruleExecutionId, Boolean.TRUE) != null) {
            return;
        }
        try {
            sceneExecutionCompletionService.awaitTerminalStatus(sceneExecutionId)
                    .whenComplete((sceneStatus, failure) -> {
                        observedExecutions.remove(ruleExecutionId);
                        try {
                            if (failure != null) {
                                markFailed(ruleExecutionId, "SCENE_COMPLETION_OBSERVATION_FAILED", safeMessage(failure));
                            } else {
                                completeFromScene(ruleExecutionId, sceneExecutionId, sceneStatus);
                            }
                        } catch (RuntimeException callbackFailure) {
                            log.warn("RuleExecution completion update failed ruleExecutionId={} errorType={}",
                                    ruleExecutionId, callbackFailure.getClass().getSimpleName());
                        }
                    });
        } catch (RuntimeException failure) {
            observedExecutions.remove(ruleExecutionId);
            markFailed(ruleExecutionId, "SCENE_COMPLETION_OBSERVATION_FAILED", safeMessage(failure));
        }
    }

    private void completeFromScene(Long ruleExecutionId, Long sceneExecutionId, String sceneStatus) {
        ruleTransactionTemplate.executeWithoutResult(status -> {
            RuleExecution execution = ruleExecutionRepository.findById(ruleExecutionId).orElse(null);
            if (execution == null || isTerminal(execution.getStatus())) {
                return;
            }
            SceneExecution scene = sceneExecutionRepository.findById(sceneExecutionId).orElse(null);
            if (scene == null) {
                failInTransaction(execution, "SCENE_EXECUTION_NOT_FOUND",
                        "The linked Scene execution could not be loaded");
                return;
            }
            if ("SUCCESS".equals(scene.getStatus())) {
                execution.setStatus(RuleExecutionStatus.SUCCESS);
                execution.setFailureCode(null);
                execution.setFailureMessage(null);
            } else if ("FAILED".equals(scene.getStatus()) || "PARTIAL_FAILURE".equals(scene.getStatus())) {
                execution.setStatus(RuleExecutionStatus.FAILED);
                execution.setFailureCode(truncate(scene.getFailureCode(), 50, "SCENE_EXECUTION_FAILED"));
                execution.setFailureMessage(truncate(scene.getFailureMessage(), 500,
                        "The linked Scene execution failed"));
            } else if (sceneStatus != null && !sceneStatus.isBlank()) {
                return;
            } else {
                return;
            }
            execution.setCompletedAt(Instant.now());
            execution.setUpdatedAt(Instant.now());
            ruleExecutionRepository.save(execution);
            if (ruleRealtimeEventService != null) ruleRealtimeEventService.emitRuleExecutionAfterCommit(execution);
        });
    }

    private void markFailed(Long ruleExecutionId, String code, String message) {
        ruleTransactionTemplate.executeWithoutResult(status -> {
            RuleExecution execution = ruleExecutionRepository.findById(ruleExecutionId).orElse(null);
            if (execution == null || isTerminal(execution.getStatus())) {
                return;
            }
            failInTransaction(execution, code, message);
        });
    }

    private void failInTransaction(RuleExecution execution, String code, String message) {
        execution.setStatus(RuleExecutionStatus.FAILED);
        execution.setFailureCode(truncate(code, 50, "RULE_EXECUTION_FAILED"));
        execution.setFailureMessage(truncate(message, 500, "Rule execution failed"));
        execution.setCompletedAt(Instant.now());
        execution.setUpdatedAt(Instant.now());
        ruleExecutionRepository.save(execution);
        if (ruleRealtimeEventService != null) ruleRealtimeEventService.emitRuleExecutionAfterCommit(execution);
    }

    /**
     * Crash recovery for claims that were committed before a process restart.
     * The snapshot contains the original Scene/actor IDs, so a Rule edit
     * cannot mix a new Scene with an old threshold edge.
     */
    @Scheduled(fixedDelayString = "${casahost.rule-engine.reconcile-interval-ms:10000}")
    public void reconcileInFlight() {
        List<RuleExecution> executions;
        try {
            executions = ruleExecutionRepository.findByStatusIn(
                    List.of(RuleExecutionStatus.CLAIMED, RuleExecutionStatus.TRIGGERED));
        } catch (RuntimeException failure) {
            log.warn("RuleExecution reconciliation query failed errorType={}",
                    failure.getClass().getSimpleName());
            return;
        }

        for (RuleExecution execution : executions) {
            if (execution == null || execution.getId() == null) continue;
            try {
                ruleEvaluationExecutor.execute(() -> reconcileOne(execution.getId()));
            } catch (RuntimeException rejected) {
                log.warn("RuleExecution reconciliation queue rejected id={} errorType={}",
                        execution.getId(), rejected.getClass().getSimpleName());
            }
        }
    }

    private void reconcileOne(Long ruleExecutionId) {
        RuleExecution execution = ruleTransactionTemplate.execute(status ->
                ruleExecutionRepository.findWithRelationsById(ruleExecutionId).orElse(null));
        if (execution == null || isTerminal(execution.getStatus())) return;

        if (execution.getSceneExecution() != null) {
            Long sceneExecutionId = execution.getSceneExecution().getId();
            if (sceneExecutionId == null) return;
            SceneExecution scene = sceneExecutionRepository.findById(sceneExecutionId).orElse(null);
            if (scene != null && isSceneTerminal(scene.getStatus())) {
                completeFromScene(ruleExecutionId, sceneExecutionId, scene.getStatus());
            } else {
                observeCompletion(ruleExecutionId, sceneExecutionId);
            }
            return;
        }

        RuleTriggerClaim claim = claimFromSnapshot(execution);
        if (claim == null) {
            markFailed(ruleExecutionId, "RULE_CLAIM_SNAPSHOT_INVALID", "The Rule trigger snapshot could not be resumed");
        } else {
            dispatch(claim);
        }
    }

    private RuleTriggerClaim claimFromSnapshot(RuleExecution execution) {
        try {
            JsonNode snapshot = objectMapper.readTree(execution.getSafeTriggerSnapshot());
            if (snapshot == null || !snapshot.isObject()) return null;
            return new RuleTriggerClaim(execution.getId(), execution.getRule().getId(),
                    snapshot.path("propertyId").isIntegralNumber() ? snapshot.get("propertyId").longValue()
                            : execution.getProperty().getId(),
                    snapshot.path("sceneId").isIntegralNumber() ? snapshot.get("sceneId").longValue() : null,
                    snapshot.path("actorId").isIntegralNumber() ? snapshot.get("actorId").longValue() : null,
                    snapshot.path("sourceDeviceId").isIntegralNumber() ? snapshot.get("sourceDeviceId").longValue() : null,
                    execution.getTriggerSequence(), snapshot.path("ruleVersion").isIntegralNumber()
                            ? snapshot.get("ruleVersion").longValue() : execution.getRule().getVersion(),
                    execution.getIdempotencyKey(),
                    execution.getSafeTriggerSnapshot(), execution.getCausalChainId(),
                    execution.getAutomationDepth(), execution.getParentRuleExecutionId());
        } catch (Exception malformed) {
            return null;
        }
    }

    private boolean isSceneTerminal(String status) {
        return "SUCCESS".equals(status) || "FAILED".equals(status) || "PARTIAL_FAILURE".equals(status);
    }

    private boolean isTerminal(RuleExecutionStatus status) {
        return status == RuleExecutionStatus.SUCCESS || status == RuleExecutionStatus.FAILED
                || status == RuleExecutionStatus.SKIPPED;
    }

    private String failureCode(RuntimeException failure) {
        if (failure instanceof CustomException custom && custom.getError() != null) {
            return custom.getError();
        }
        return "SCENE_EXECUTION_FAILED";
    }

    private String safeMessage(Throwable failure) {
        String message = failure.getMessage();
        if (message == null || message.isBlank()) return failure.getClass().getSimpleName();
        return message;
    }

    private String truncate(String value, int max, String fallback) {
        String resolved = value == null || value.isBlank() ? fallback : value;
        return resolved.length() <= max ? resolved : resolved.substring(0, max);
    }
}
