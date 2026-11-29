package com.casahost.backend.rules.service;

import com.casahost.backend.execution.service.DeviceSseEmitterService;
import com.casahost.backend.rules.dto.RuleChangedEvent;
import com.casahost.backend.rules.dto.RuleExecutionChangedEvent;
import com.casahost.backend.rules.entity.Rule;
import com.casahost.backend.rules.entity.RuleExecution;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.task.TaskExecutor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.List;

/**
 * Property-scoped Rule realtime over the existing Owner SSE connection.
 * Payloads are snapshotted before commit and fanout is asynchronous.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class RuleRealtimeEventService {

    private final DeviceSseEmitterService deviceSseEmitterService;
    @Qualifier("ruleRealtimeEventExecutor")
    private final TaskExecutor ruleRealtimeEventExecutor;
    private final ObjectMapper objectMapper;

    public void emitRuleAfterCommit(Rule rule) {
        if (rule == null || rule.getId() == null || rule.getProperty() == null) return;
        final RuleChangedEvent event;
        try {
            event = RuleChangedEvent.builder()
                    .ruleId(rule.getId())
                    .propertyId(rule.getProperty().getId())
                    .name(rule.getName())
                    .enabled(rule.isEnabled())
                    .version(rule.getVersion())
                    .updatedAt(rule.getUpdatedAt())
                    .archivedAt(rule.getDeletedAt())
                    .build();
        } catch (RuntimeException ex) {
            log.warn("Unable to snapshot Rule {} for realtime", rule.getId(), ex);
            return;
        }
        registerAfterCommit(() -> dispatchRule(event), "Rule " + rule.getId());
    }

    public void emitRuleExecutionAfterCommit(RuleExecution execution) {
        if (execution == null || execution.getId() == null || execution.getProperty() == null) return;
        final RuleExecutionChangedEvent event;
        try {
            Rule rule = execution.getRule();
            event = RuleExecutionChangedEvent.builder()
                    .ruleExecutionId(execution.getId())
                    .ruleId(rule == null ? null : rule.getId())
                    .ruleName(rule == null ? null : rule.getName())
                    .propertyId(execution.getProperty().getId())
                    .triggerType(rule == null ? null : rule.getTriggerType())
                    .triggeredAt(execution.getTriggeredAt())
                    .triggerSnapshot(safeSnapshot(execution.getSafeTriggerSnapshot()))
                    .status(execution.getStatus())
                    .sceneExecutionId(execution.getSceneExecution() == null ? null : execution.getSceneExecution().getId())
                    .failureCode(execution.getFailureCode())
                    .failureMessage(safeFailureMessage(execution.getFailureCode()))
                    .startedAt(execution.getStartedAt())
                    .completedAt(execution.getCompletedAt())
                    .createdAt(execution.getCreatedAt())
                    .updatedAt(execution.getUpdatedAt())
                    .triggerSequence(execution.getTriggerSequence())
                    .build();
        } catch (RuntimeException ex) {
            log.warn("Unable to snapshot RuleExecution {} for realtime", execution.getId(), ex);
            return;
        }
        registerAfterCommit(() -> dispatchExecution(event), "RuleExecution " + execution.getId());
    }

    private void registerAfterCommit(Runnable dispatch, String description) {
        try {
            if (TransactionSynchronizationManager.isSynchronizationActive()) {
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override
                    public void afterCommit() {
                        schedule(dispatch, description);
                    }
                });
            } else {
                // Used by already-durable recovery callbacks and lightweight
                // service tests; production mutations are transactional.
                schedule(dispatch, description);
            }
        } catch (RuntimeException ex) {
            log.warn("Unable to register Rule realtime event for {}", description, ex);
        }
    }

    private void schedule(Runnable dispatch, String description) {
        try {
            ruleRealtimeEventExecutor.execute(dispatch);
        } catch (RuntimeException ex) {
            log.warn("Rule realtime event dropped for {}", description, ex);
        }
    }

    private void dispatchRule(RuleChangedEvent event) {
        try {
            deviceSseEmitterService.emitSceneEvent(event.getPropertyId(), "RULE_CHANGED", event);
        } catch (RuntimeException ex) {
            log.debug("Rule realtime fanout failed for {}", event.getRuleId(), ex);
        }
    }

    private void dispatchExecution(RuleExecutionChangedEvent event) {
        try {
            deviceSseEmitterService.emitSceneEvent(event.getPropertyId(), "RULE_EXECUTION_CHANGED", event);
        } catch (RuntimeException ex) {
            log.debug("RuleExecution realtime fanout failed for {}", event.getRuleExecutionId(), ex);
        }
    }

    private JsonNode safeSnapshot(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            JsonNode parsed = objectMapper.readTree(raw);
            if (parsed == null || !parsed.isObject()) return null;
            ObjectNode safe = objectMapper.createObjectNode();
            for (String field : List.of("field", "value", "previousValue", "newValue", "expectedValue",
                    "operator", "threshold", "resetThreshold", "deviceId", "deviceKey", "stateRevision",
                    "stateReason", "originType", "conditionResult", "configurationInvalid")) {
                JsonNode value = parsed.get(field);
                if (value != null && (value.isTextual() || value.isNumber() || value.isBoolean())) {
                    safe.set(field, value);
                }
            }
            JsonNode leaves = parsed.get("evaluatedLeaves");
            if (leaves != null && leaves.isArray()) {
                var safeLeaves = objectMapper.createArrayNode();
                int count = 0;
                for (JsonNode leaf : leaves) {
                    if (count++ >= 32 || leaf == null || !leaf.isObject()) break;
                    ObjectNode safeLeaf = objectMapper.createObjectNode();
                    for (String field : List.of("sourceType", "sourceDeviceId", "field", "operator",
                            "expectedValue", "actualValue", "result")) {
                        JsonNode value = leaf.get(field);
                        if (value != null && (value.isTextual() || value.isNumber() || value.isBoolean())) {
                            safeLeaf.set(field, value);
                        }
                    }
                    safeLeaves.add(safeLeaf);
                }
                safe.set("evaluatedLeaves", safeLeaves);
            }
            return safe;
        } catch (Exception ignored) {
            return null;
        }
    }

    private String safeFailureMessage(String code) {
        if (code == null) return null;
        if ("COOLDOWN_ACTIVE".equals(code)) return "The Rule cooldown suppressed this trigger.";
        if ("CONDITIONS_NOT_MET".equals(code)) return "The Rule conditions were not met.";
        if ("CONDITION_VALUE_UNAVAILABLE".equals(code)) return "A Rule condition value was unavailable.";
        if ("CONDITION_CONFIGURATION_INVALID".equals(code)) return "The Rule condition configuration is invalid.";
        if ("CONTROLLER_NOT_READY".equals(code)) return "The controller was not ready.";
        if (code.startsWith("RULE_NO_LONGER")) return "The Rule changed before it could run.";
        if (code.startsWith("SCENE_EXECUTION")) return "The linked scene could not be completed.";
        return "The Rule action could not be completed.";
    }
}
