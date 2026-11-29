package com.casahost.backend.rules.service;

import com.casahost.backend.automation.AutomationContext;
import com.casahost.backend.ml.data.DataEnvironment;
import com.casahost.backend.ml.data.DataEnvironmentProvider;
import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.rules.entity.Rule;
import com.casahost.backend.rules.entity.RuleComparisonOperator;
import com.casahost.backend.rules.entity.RuleConditionState;
import com.casahost.backend.rules.entity.RuleExecution;
import com.casahost.backend.rules.entity.RuleExecutionStatus;
import com.casahost.backend.rules.entity.RuleRuntimeState;
import com.casahost.backend.rules.entity.RuleTriggerType;
import com.casahost.backend.rules.entity.RuleValueType;
import com.casahost.backend.rules.event.TelemetryCommittedEvent;
import com.casahost.backend.rules.repository.RuleExecutionRepository;
import com.casahost.backend.rules.repository.RuleRepository;
import com.casahost.backend.rules.repository.RuleRuntimeStateRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Objects;

/**
 * Evaluates only telemetry-threshold Rules.  Every state transition and
 * RuleExecution claim is committed in a short transaction before dispatching
 * to the existing SceneExecutionService.
 */
@Slf4j
@Service
public class TelemetryRuleEvaluator {

    private static final int MAX_TRIGGER_SNAPSHOT_LENGTH = 2_000;
    private static final int CLAIM_LEASE_SECONDS = 120;

    private final RuleRepository ruleRepository;
    private final RuleRuntimeStateRepository ruleRuntimeStateRepository;
    private final RuleExecutionRepository ruleExecutionRepository;
    private final RuleExecutionCoordinator ruleExecutionCoordinator;
    private final ObjectMapper objectMapper;
    @Qualifier("ruleTransactionTemplate")
    private final TransactionTemplate ruleTransactionTemplate;
    private final RuleConditionEvaluationService conditionEvaluationService;
    private RuleRealtimeEventService ruleRealtimeEventService;
    private DataEnvironmentProvider dataEnvironmentProvider;

    /** Spring's production constructor keeps condition evaluation mandatory. */
    @Autowired
    public TelemetryRuleEvaluator(RuleRepository ruleRepository,
                                  RuleRuntimeStateRepository ruleRuntimeStateRepository,
                                  RuleExecutionRepository ruleExecutionRepository,
                                  RuleExecutionCoordinator ruleExecutionCoordinator,
                                  ObjectMapper objectMapper,
                                  @Qualifier("ruleTransactionTemplate") TransactionTemplate ruleTransactionTemplate,
                                  RuleConditionEvaluationService conditionEvaluationService) {
        this.ruleRepository = ruleRepository;
        this.ruleRuntimeStateRepository = ruleRuntimeStateRepository;
        this.ruleExecutionRepository = ruleExecutionRepository;
        this.ruleExecutionCoordinator = ruleExecutionCoordinator;
        this.objectMapper = objectMapper;
        this.ruleTransactionTemplate = ruleTransactionTemplate;
        this.conditionEvaluationService = conditionEvaluationService;
    }

    /** Compatibility constructor for focused unit tests and legacy callers. */
    TelemetryRuleEvaluator(RuleRepository ruleRepository,
                           RuleRuntimeStateRepository ruleRuntimeStateRepository,
                           RuleExecutionRepository ruleExecutionRepository,
                           RuleExecutionCoordinator ruleExecutionCoordinator,
                           ObjectMapper objectMapper,
                           TransactionTemplate ruleTransactionTemplate) {
        this(ruleRepository, ruleRuntimeStateRepository, ruleExecutionRepository, ruleExecutionCoordinator,
                objectMapper, ruleTransactionTemplate, null);
    }

    @Autowired(required = false)
    public void setRuleRealtimeEventService(RuleRealtimeEventService service) {
        this.ruleRealtimeEventService = service;
    }

    @Autowired(required = false)
    public void setDataEnvironmentProvider(DataEnvironmentProvider provider) {
        this.dataEnvironmentProvider = provider;
    }

    /** Called by the post-commit listener on the bounded Rule worker. */
    public void evaluate(TelemetryCommittedEvent event) {
        if (event == null || event.deviceId() == null || event.propertyId() == null) {
            return;
        }

        JsonNode telemetry = extractTelemetry(event.telemetryJson());
        if (telemetry == null) {
            return;
        }

        final List<Long> ruleIds;
        try {
            // This is deliberately source-scoped; no full Rule-table scan is
            // performed for a frequent telemetry packet.
            ruleIds = ruleRepository.findEnabledTelemetryRuleIdsBySourceDeviceId(event.deviceId());
        } catch (RuntimeException failure) {
            log.warn("Telemetry Rule lookup failed deviceId={} errorType={}", event.deviceId(),
                    failure.getClass().getSimpleName());
            return;
        }

        for (Long ruleId : ruleIds) {
            if (ruleId == null) {
                continue;
            }
            try {
                RuleTriggerClaim claim = ruleTransactionTemplate.execute(status ->
                        claimIfRisingEdge(ruleId, event, telemetry));
                if (claim != null) {
                    ruleExecutionCoordinator.dispatch(claim);
                }
            } catch (RuntimeException failure) {
                // A malformed sample or a single broken Rule must not poison
                // MQTT ingestion or prevent other Rules from being evaluated.
                log.warn("Telemetry Rule evaluation failed ruleId={} deviceId={} errorType={}",
                        ruleId, event.deviceId(), failure.getClass().getSimpleName());
            }
        }
    }

    /** Package-visible for focused evaluator tests. */
    RuleTriggerClaim claimIfRisingEdge(Long ruleId, TelemetryCommittedEvent event, JsonNode telemetry) {
        RuleRuntimeState runtime = ruleRuntimeStateRepository.findByRuleIdForUpdate(ruleId).orElse(null);
        if (runtime == null || runtime.getRule() == null) {
            return null;
        }

        Rule rule = runtime.getRule();
        if (!isCurrentTelemetryRule(rule, event)) {
            return null;
        }

        RuleTriggerFieldRegistry.Definition definition = RuleTriggerFieldRegistry
                .find(RuleTriggerType.TELEMETRY_THRESHOLD, rule.getSourceField())
                .orElse(null);
        if (definition == null || definition.valueType() != RuleValueType.NUMBER
                || !definition.supportsDeviceType(rule.getSourceDevice().getDeviceType())) {
            return null;
        }

        JsonNode rawValue = telemetry.get(definition.canonicalField());
        BigDecimal observed = numericValue(rawValue);
        BigDecimal threshold = decimalValue(rule.getComparisonValue());
        BigDecimal reset = decimalValue(rule.getResetValue());
        if (observed == null || threshold == null || (rule.getResetValue() != null && reset == null)) {
            return null;
        }

        Instant now = Instant.now();
        boolean predicate = matches(rule.getComparisonOperator(), observed, threshold);
        RuleConditionState previous = runtime.getConditionState() == null
                ? RuleConditionState.UNKNOWN : runtime.getConditionState();

        // A configuration edit or a re-enable changes rules.version.  Treat
        // the first observation under that version as a fresh baseline.
        if (!Objects.equals(runtime.getConfigurationVersion(), rule.getVersion())) {
            previous = RuleConditionState.UNKNOWN;
            runtime.setConfigurationVersion(rule.getVersion());
            runtime.setConditionState(RuleConditionState.UNKNOWN);
            runtime.setLastTriggeredAt(null);
        }

        RuleConditionState next = transition(previous, predicate, rule.getComparisonOperator(), observed, reset);
        runtime.setLastObservedValue(observed.stripTrailingZeros().toPlainString());
        runtime.setLastEvaluatedAt(now);
        runtime.setConditionState(next);

        boolean risingEdge = previous == RuleConditionState.FALSE && next == RuleConditionState.TRUE;
        if (!risingEdge) {
            ruleRuntimeStateRepository.save(runtime);
            return null;
        }

        long nextSequence = (runtime.getTriggerSequence() == null ? 0L : runtime.getTriggerSequence()) + 1L;
        runtime.setTriggerSequence(nextSequence);
        String idempotencyKey = "rule:" + rule.getId() + ":" + nextSequence;
        String snapshot = triggerSnapshot(rule, event, observed, threshold, reset);
        String causalChainId = AutomationContext.newCausalChainId();
        int automationDepth = 1;

        if (hasConditionTree(rule)) {
            RuleConditionEvaluationService.Evaluation conditions = evaluateConditionsSafely(rule, event);
            snapshot = mergeConditionSnapshot(snapshot, conditions.snapshotJson());
            if (!conditions.satisfied()) {
                RuleExecution skipped = RuleExecution.builder()
                        .rule(rule)
                        .property(rule.getProperty())
                        .status(RuleExecutionStatus.SKIPPED)
                        .triggeredAt(now)
                        .triggerEventType(RuleTriggerType.TELEMETRY_THRESHOLD.name())
                        .safeTriggerSnapshot(snapshot)
                        .idempotencyKey(idempotencyKey)
                        .triggerSequence(nextSequence)
                        .causalChainId(causalChainId)
                        .automationDepth(automationDepth)
                        .claimedAt(now)
                        .claimOwner("rule-engine")
                        .completedAt(now)
                        .failureCode(conditions.failureCode() == null
                                ? "CONDITION_VALUE_UNAVAILABLE" : conditions.failureCode())
                        .failureMessage("The Rule conditions were not satisfied")
                        .dataEnvironment(dataEnvironment())
                        .build();
                ruleRuntimeStateRepository.save(runtime);
                ruleExecutionRepository.saveAndFlush(skipped);
                if (ruleRealtimeEventService != null) ruleRealtimeEventService.emitRuleExecutionAfterCommit(skipped);
                return null;
            }
        }

        if (isCooldownActive(rule, runtime, now)) {
            // A suppressed edge is represented once, while steady TRUE
            // observations never create history rows.
            RuleExecution skipped = RuleExecution.builder()
                    .rule(rule)
                    .property(rule.getProperty())
                    .status(RuleExecutionStatus.SKIPPED)
                    .triggeredAt(now)
                    .triggerEventType(RuleTriggerType.TELEMETRY_THRESHOLD.name())
                    .safeTriggerSnapshot(snapshot)
                    .idempotencyKey(idempotencyKey)
                    .triggerSequence(nextSequence)
                    .causalChainId(causalChainId)
                    .automationDepth(automationDepth)
                    .claimedAt(now)
                    .claimOwner("rule-engine")
                    .completedAt(now)
                    .failureCode("COOLDOWN_ACTIVE")
                    .failureMessage("The Rule cooldown suppressed this trigger edge")
                    .dataEnvironment(dataEnvironment())
                    .build();
            ruleRuntimeStateRepository.save(runtime);
            ruleExecutionRepository.saveAndFlush(skipped);
            if (ruleRealtimeEventService != null) ruleRealtimeEventService.emitRuleExecutionAfterCommit(skipped);
            return null;
        }

        runtime.setLastTriggeredAt(now);
        ruleRuntimeStateRepository.save(runtime);

        RuleExecution claim = RuleExecution.builder()
                .rule(rule)
                .property(rule.getProperty())
                .status(RuleExecutionStatus.CLAIMED)
                .triggeredAt(now)
                .triggerEventType(RuleTriggerType.TELEMETRY_THRESHOLD.name())
                .safeTriggerSnapshot(snapshot)
                .idempotencyKey(idempotencyKey)
                .triggerSequence(nextSequence)
                .causalChainId(causalChainId)
                .automationDepth(automationDepth)
                .claimedAt(now)
                .claimOwner("rule-engine")
                .claimExpiresAt(now.plusSeconds(CLAIM_LEASE_SECONDS))
                .dataEnvironment(dataEnvironment())
                .build();
        RuleExecution saved = ruleExecutionRepository.saveAndFlush(claim);
        if (ruleRealtimeEventService != null) ruleRealtimeEventService.emitRuleExecutionAfterCommit(saved);

        Long actorId = rule.getCreatedByUser() == null ? null : rule.getCreatedByUser().getId();
        return new RuleTriggerClaim(saved.getId(), rule.getId(), rule.getProperty().getId(), rule.getScene().getId(),
                actorId, rule.getSourceDevice().getId(), nextSequence, rule.getVersion(), idempotencyKey, snapshot,
                saved.getCausalChainId(), saved.getAutomationDepth(), saved.getParentRuleExecutionId());
    }

    private DataEnvironment dataEnvironment() {
        return dataEnvironmentProvider == null ? DataEnvironment.UNKNOWN : dataEnvironmentProvider.current();
    }

    private boolean hasConditionTree(Rule rule) {
        return rule != null && rule.getConditionTree() != null;
    }

    private String mergeConditionSnapshot(String triggerSnapshot, String conditionSnapshot) {
        if (conditionEvaluationService == null) {
            try {
                JsonNode parsed = objectMapper.readTree(triggerSnapshot);
                if (parsed != null && parsed.isObject()) {
                    ObjectNode fallback = (ObjectNode) parsed;
                    fallback.put("conditionResult", "UNKNOWN");
                    fallback.put("configurationInvalid", true);
                    return objectMapper.writeValueAsString(fallback);
                }
            } catch (Exception ignored) {
                // Keep the original bounded trigger snapshot if serialization
                // itself is unavailable; the execution remains SKIPPED.
            }
            return triggerSnapshot;
        }
        return conditionEvaluationService.mergeIntoTriggerSnapshot(triggerSnapshot, conditionSnapshot);
    }

    private RuleConditionEvaluationService.Evaluation evaluateConditionsSafely(
            Rule rule, TelemetryCommittedEvent event) {
        if (conditionEvaluationService == null) {
            return RuleConditionEvaluationService.Evaluation.invalidConfiguration();
        }
        try {
            return conditionEvaluationService.evaluate(rule, null, event);
        } catch (RuntimeException failure) {
            log.warn("Condition evaluation failed closed ruleId={} errorType={}",
                    rule == null ? null : rule.getId(), failure.getClass().getSimpleName());
            return RuleConditionEvaluationService.Evaluation.invalidConfiguration();
        }
    }

    private boolean isCurrentTelemetryRule(Rule rule, TelemetryCommittedEvent event) {
        if (rule.getTriggerType() != RuleTriggerType.TELEMETRY_THRESHOLD || !rule.isEnabled()
                || rule.getDeletedAt() != null || rule.getProperty() == null || rule.getSourceDevice() == null
                || rule.getScene() == null || rule.getScene().getProperty() == null
                || !Objects.equals(rule.getProperty().getId(), event.propertyId())
                || !Objects.equals(rule.getSourceDevice().getId(), event.deviceId())
                || !Objects.equals(rule.getScene().getProperty().getId(), rule.getProperty().getId())
                || rule.getSourceDevice().getConfigurationStatus() != ConfigurationStatus.ACTIVE) {
            return false;
        }
        return rule.getSourceDevice().getPropertyId() != null
                && Objects.equals(rule.getSourceDevice().getPropertyId(), rule.getProperty().getId());
    }

    private RuleConditionState transition(RuleConditionState previous, boolean predicate,
                                          RuleComparisonOperator operator, BigDecimal observed,
                                          BigDecimal reset) {
        return RulePredicateSemantics.transition(previous, predicate, operator, observed, reset);
    }

    private boolean matches(RuleComparisonOperator operator, BigDecimal observed, BigDecimal threshold) {
        return RulePredicateSemantics.matches(operator, observed, threshold);
    }

    private boolean isCooldownActive(Rule rule, RuleRuntimeState runtime, Instant now) {
        return rule.getCooldownSeconds() > 0 && runtime.getLastTriggeredAt() != null
                && now.isBefore(runtime.getLastTriggeredAt().plusSeconds(rule.getCooldownSeconds()));
    }

    private JsonNode extractTelemetry(String telemetryJson) {
        if (telemetryJson == null || telemetryJson.isBlank()) {
            return null;
        }
        try {
            JsonNode root = objectMapper.readTree(telemetryJson);
            if (root == null || !root.isObject()) {
                return null;
            }
            if (root.has("telemetry")) {
                JsonNode nested = root.get("telemetry");
                return nested != null && nested.isObject() ? nested : null;
            }
            return root;
        } catch (JsonProcessingException | RuntimeException malformed) {
            return null;
        }
    }

    private BigDecimal numericValue(JsonNode value) {
        return RulePredicateSemantics.numericValue(value);
    }

    private BigDecimal decimalValue(String value) {
        return RulePredicateSemantics.decimalValue(value);
    }

    private String triggerSnapshot(Rule rule, TelemetryCommittedEvent event, BigDecimal observed,
                                   BigDecimal threshold, BigDecimal reset) {
        ObjectNode snapshot = objectMapper.createObjectNode();
        snapshot.put("field", rule.getSourceField());
        snapshot.put("value", observed);
        snapshot.put("operator", rule.getComparisonOperator().name());
        snapshot.put("threshold", threshold);
        if (reset != null) snapshot.put("resetThreshold", reset);
        snapshot.put("ruleId", rule.getId());
        snapshot.put("ruleVersion", rule.getVersion());
        snapshot.put("propertyId", event.propertyId());
        snapshot.put("sourceDeviceId", event.deviceId());
        snapshot.put("sceneId", rule.getScene().getId());
        if (rule.getCreatedByUser() != null) snapshot.put("actorId", rule.getCreatedByUser().getId());
        try {
            String json = objectMapper.writeValueAsString(snapshot);
            return json.length() <= MAX_TRIGGER_SNAPSHOT_LENGTH
                    ? json : json.substring(0, MAX_TRIGGER_SNAPSHOT_LENGTH);
        } catch (JsonProcessingException failure) {
            return "{\"field\":\"" + rule.getSourceField() + "\"}";
        }
    }
}
