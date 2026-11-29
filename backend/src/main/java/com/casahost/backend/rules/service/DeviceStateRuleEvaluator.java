package com.casahost.backend.rules.service;

import com.casahost.backend.automation.AutomationContext;
import com.casahost.backend.automation.AutomationOriginType;
import com.casahost.backend.ml.data.DataEnvironment;
import com.casahost.backend.ml.data.DataEnvironmentProvider;
import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.execution.event.DeviceStateCommittedEvent;
import com.casahost.backend.execution.event.DeviceStateCorrelationStatus;
import com.casahost.backend.execution.event.DeviceStateProvenance;
import com.casahost.backend.execution.event.DeviceStateReason;
import com.casahost.backend.rules.entity.Rule;
import com.casahost.backend.rules.entity.RuleComparisonOperator;
import com.casahost.backend.rules.entity.RuleConditionState;
import com.casahost.backend.rules.entity.RuleExecution;
import com.casahost.backend.rules.entity.RuleExecutionStatus;
import com.casahost.backend.rules.entity.RuleRuntimeState;
import com.casahost.backend.rules.entity.RuleTriggerType;
import com.casahost.backend.rules.entity.RuleValueType;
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
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;

/**
 * Evaluates DEVICE_STATE_CHANGED Rules from committed state snapshots.
 *
 * The evaluator is deliberately separate from the MQTT and Owner realtime
 * paths.  A short, row-locked transaction consumes one committed state
 * revision and, when a genuine rising edge exists, durably claims the Rule
 * execution before Scene dispatch occurs.
 */
@Slf4j
@Service
public class DeviceStateRuleEvaluator {

    private static final int MAX_TRIGGER_SNAPSHOT_LENGTH = 2_000;
    private static final int CLAIM_LEASE_SECONDS = 120;
    private static final String CLAIM_OWNER = "rule-engine";

    private final RuleRepository ruleRepository;
    private final RuleRuntimeStateRepository ruleRuntimeStateRepository;
    private final RuleExecutionRepository ruleExecutionRepository;
    private final RuleExecutionCoordinator ruleExecutionCoordinator;
    private final ObjectMapper objectMapper;
    private final TransactionTemplate ruleTransactionTemplate;
    private final RuleConditionEvaluationService conditionEvaluationService;
    private RuleRealtimeEventService ruleRealtimeEventService;
    private DataEnvironmentProvider dataEnvironmentProvider;

    /** Spring's production constructor keeps condition evaluation mandatory. */
    @Autowired
    public DeviceStateRuleEvaluator(RuleRepository ruleRepository,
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
    DeviceStateRuleEvaluator(RuleRepository ruleRepository,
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
    public void evaluate(DeviceStateCommittedEvent event) {
        if (event == null || event.propertyId() == null || event.deviceId() == null) {
            return;
        }

        final List<Long> ruleIds;
        try {
            ruleIds = ruleRepository.findEnabledDeviceStateRuleIdsByPropertyIdAndSourceDeviceId(
                    event.propertyId(), event.deviceId());
        } catch (RuntimeException failure) {
            log.warn("Device-state Rule lookup failed propertyId={} deviceId={} errorType={}",
                    event.propertyId(), event.deviceId(), failure.getClass().getSimpleName());
            return;
        }
        if (ruleIds == null || ruleIds.isEmpty()) return;

        for (Long ruleId : ruleIds) {
            if (ruleId == null) continue;
            try {
                RuleTriggerClaim claim = ruleTransactionTemplate.execute(status ->
                        claimIfRisingEdge(ruleId, event));
                if (claim != null) {
                    // Scene dispatch is intentionally outside the claim
                    // transaction.  The coordinator uses the existing
                    // SceneExecutionService and completion lifecycle.
                    ruleExecutionCoordinator.dispatch(claim);
                }
            } catch (RuntimeException failure) {
                // One malformed Rule or stale relation must not prevent the
                // remaining source-scoped Rules from consuming the event.
                log.warn("Device-state Rule evaluation failed ruleId={} deviceId={} revision={} errorType={}",
                        ruleId, event.deviceId(), event.stateRevision(), failure.getClass().getSimpleName());
            }
        }
    }

    /** Package-visible for focused evaluator tests. Must run in a transaction. */
    RuleTriggerClaim claimIfRisingEdge(Long ruleId, DeviceStateCommittedEvent event) {
        RuleRuntimeState runtime = ruleRuntimeStateRepository.findByRuleIdForUpdate(ruleId).orElse(null);
        if (runtime == null || runtime.getRule() == null) return null;

        Rule rule = runtime.getRule();
        if (!isCurrentStateRule(rule, event)) return null;

        boolean configurationChanged = !Objects.equals(runtime.getConfigurationVersion(), rule.getVersion());
        if (configurationChanged) {
            // A Rule edit can point at a different device whose revisions are
            // unrelated.  Reset the revision gate before consuming the first
            // observation under the new configuration version.
            runtime.setConfigurationVersion(rule.getVersion());
            runtime.setConditionState(RuleConditionState.UNKNOWN);
            runtime.setLastObservedValue(null);
            runtime.setLastEvaluatedAt(null);
            runtime.setLastTriggeredAt(null);
            runtime.setLastProcessedStateRevision(0L);
        } else if (event.stateRevision() <= safeRevision(runtime.getLastProcessedStateRevision())) {
            return null;
        }

        JsonNode state = extractState(event.currentStateJson());
        RuleTriggerFieldRegistry.Definition definition = RuleTriggerFieldRegistry
                .find(RuleTriggerType.DEVICE_STATE_CHANGED, rule.getSourceField()).orElse(null);
        if (definition == null || !definition.supportsDeviceType(rule.getSourceDevice().getDeviceType())
                || definition.valueType() != rule.getValueType()) {
            consumeWithoutPredicateChange(runtime, event);
            return null;
        }

        JsonNode observedNode = state == null ? null : state.get(definition.canonicalField());
        PredicateValue observed = parseObserved(definition, rule, observedNode);
        if (observed == null) {
            // Missing/invalid fields are still consumed.  This prevents a
            // later retry of the same revision from repeatedly attempting a
            // predicate that the committed state did not contain.
            consumeWithoutPredicateChange(runtime, event);
            return null;
        }

        Instant now = event.committedAt() == null ? Instant.now() : event.committedAt();
        RuleConditionState previous = runtime.getConditionState() == null
                ? RuleConditionState.UNKNOWN : runtime.getConditionState();
        boolean predicate = observed.matches(rule.getComparisonOperator(), rule.getComparisonValue());
        RuleConditionState next = nextState(previous, predicate, definition, rule, observed);

        runtime.setLastObservedValue(observed.persistedValue());
        runtime.setLastEvaluatedAt(now);
        runtime.setLastProcessedStateRevision(event.stateRevision());
        runtime.setConditionState(next);

        // BOOT_SYNC is a physical reconciliation baseline, never an
        // automation stimulus.  It may re-arm a TRUE rule when the actual
        // boot state is FALSE, but it cannot increment trigger sequence or
        // alter cooldown/last-trigger timestamps.
        if (event.stateReason() == DeviceStateReason.BOOT_SYNC) {
            ruleRuntimeStateRepository.save(runtime);
            return null;
        }

        boolean risingEdge = previous == RuleConditionState.FALSE
                && next == RuleConditionState.TRUE;
        if (!risingEdge) {
            ruleRuntimeStateRepository.save(runtime);
            return null;
        }

        long nextSequence = safeSequence(runtime.getTriggerSequence()) + 1L;
        runtime.setTriggerSequence(nextSequence);
        Lineage lineage = lineageFor(event);
        String idempotencyKey = "rule:" + rule.getId() + ":" + nextSequence;
        String snapshot = triggerSnapshot(rule, event, definition, observed, observedNode, state);

        if (isAutomationLoop(rule.getId(), lineage.parentRuleExecutionId())) {
            persistSkipped(runtime, rule, lineage, nextSequence, idempotencyKey, snapshot,
                    "AUTOMATION_LOOP_DETECTED", "The Rule already exists in the automation ancestry", now);
            return null;
        }
        if (lineage.depth() > AutomationContext.MAX_AUTOMATION_DEPTH) {
            persistSkipped(runtime, rule, lineage, nextSequence, idempotencyKey, snapshot,
                    "AUTOMATION_DEPTH_EXCEEDED", "The automation depth limit was exceeded", now);
            return null;
        }

        if (hasConditionTree(rule)) {
            RuleConditionEvaluationService.Evaluation conditions = evaluateConditionsSafely(rule, event);
            snapshot = mergeConditionSnapshot(snapshot, conditions.snapshotJson());
            if (!conditions.satisfied()) {
                persistSkipped(runtime, rule, lineage, nextSequence, idempotencyKey, snapshot,
                        conditions.failureCode() == null ? "CONDITION_VALUE_UNAVAILABLE" : conditions.failureCode(),
                        "The Rule conditions were not satisfied", now);
                return null;
            }
        }
        if (isCooldownActive(rule, runtime, now)) {
            persistSkipped(runtime, rule, lineage, nextSequence, idempotencyKey, snapshot,
                    "COOLDOWN_ACTIVE", "The Rule cooldown suppressed this trigger edge", now);
            return null;
        }

        runtime.setLastTriggeredAt(now);
        ruleRuntimeStateRepository.save(runtime);
        RuleExecution execution = RuleExecution.builder()
                .rule(rule)
                .property(rule.getProperty())
                .status(RuleExecutionStatus.CLAIMED)
                .triggeredAt(now)
                .triggerEventType(RuleTriggerType.DEVICE_STATE_CHANGED.name())
                .safeTriggerSnapshot(snapshot)
                .idempotencyKey(idempotencyKey)
                .triggerSequence(nextSequence)
                .causalChainId(lineage.chainId())
                .automationDepth(lineage.depth())
                .parentRuleExecutionId(lineage.parentRuleExecutionId())
                .claimedAt(now)
                .claimOwner(CLAIM_OWNER)
                .claimExpiresAt(now.plusSeconds(CLAIM_LEASE_SECONDS))
                .dataEnvironment(dataEnvironment())
                .build();
        RuleExecution saved = ruleExecutionRepository.saveAndFlush(execution);
        emitRealtime(saved);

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
            Rule rule, DeviceStateCommittedEvent event) {
        if (conditionEvaluationService == null) {
            return RuleConditionEvaluationService.Evaluation.invalidConfiguration();
        }
        try {
            return conditionEvaluationService.evaluate(rule, event, null);
        } catch (RuntimeException failure) {
            log.warn("Condition evaluation failed closed ruleId={} errorType={}",
                    rule == null ? null : rule.getId(), failure.getClass().getSimpleName());
            return RuleConditionEvaluationService.Evaluation.invalidConfiguration();
        }
    }

    private void persistSkipped(RuleRuntimeState runtime, Rule rule, Lineage lineage,
                                long sequence, String idempotencyKey, String snapshot,
                                String failureCode, String failureMessage, Instant now) {
        // The TRUE edge is consumed before the skip is written, so steady
        // TRUE observations cannot generate an unbounded stream of SKIPPED
        // rows.
        ruleRuntimeStateRepository.save(runtime);
        RuleExecution skipped = RuleExecution.builder()
                .rule(rule)
                .property(rule.getProperty())
                .status(RuleExecutionStatus.SKIPPED)
                .triggeredAt(now)
                .triggerEventType(RuleTriggerType.DEVICE_STATE_CHANGED.name())
                .safeTriggerSnapshot(snapshot)
                .idempotencyKey(idempotencyKey)
                .triggerSequence(sequence)
                .causalChainId(lineage.chainId())
                .automationDepth(lineage.depth())
                .parentRuleExecutionId(lineage.parentRuleExecutionId())
                .claimedAt(now)
                .claimOwner(CLAIM_OWNER)
                .completedAt(now)
                .failureCode(failureCode)
                .failureMessage(failureMessage)
                .dataEnvironment(dataEnvironment())
                .build();
        RuleExecution saved = ruleExecutionRepository.saveAndFlush(skipped);
        emitRealtime(saved);
    }

    private void consumeWithoutPredicateChange(RuleRuntimeState runtime, DeviceStateCommittedEvent event) {
        runtime.setLastProcessedStateRevision(event.stateRevision());
        runtime.setLastEvaluatedAt(event.committedAt() == null ? Instant.now() : event.committedAt());
        ruleRuntimeStateRepository.save(runtime);
    }

    private boolean isCurrentStateRule(Rule rule, DeviceStateCommittedEvent event) {
        if (rule.getTriggerType() != RuleTriggerType.DEVICE_STATE_CHANGED || !rule.isEnabled()
                || rule.getDeletedAt() != null || rule.getProperty() == null || rule.getScene() == null
                || rule.getScene().getProperty() == null || rule.getSourceDevice() == null
                || !Objects.equals(rule.getProperty().getId(), event.propertyId())
                || !Objects.equals(rule.getSourceDevice().getId(), event.deviceId())
                || !Objects.equals(rule.getScene().getProperty().getId(), rule.getProperty().getId())
                || !rule.getScene().isActive() || rule.getScene().getDeletedAt() != null
                || rule.getSourceDevice().getConfigurationStatus() != ConfigurationStatus.ACTIVE) {
            return false;
        }
        return Objects.equals(rule.getSourceDevice().getPropertyId(), rule.getProperty().getId());
    }

    private RuleConditionState nextState(RuleConditionState previous, boolean predicate,
                                         RuleTriggerFieldRegistry.Definition definition, Rule rule,
                                         PredicateValue observed) {
        if (definition.valueType() != RuleValueType.NUMBER) {
            if (previous == RuleConditionState.TRUE) return predicate
                    ? RuleConditionState.TRUE : RuleConditionState.FALSE;
            return predicate ? RuleConditionState.TRUE : RuleConditionState.FALSE;
        }
        BigDecimal reset = RulePredicateSemantics.decimalValue(rule.getResetValue());
        return RulePredicateSemantics.transition(previous, predicate, rule.getComparisonOperator(),
                observed.numericValue(), reset);
    }

    private PredicateValue parseObserved(RuleTriggerFieldRegistry.Definition definition, Rule rule, JsonNode node) {
        if (node == null || node.isNull()) return null;
        if (definition.valueType() == RuleValueType.ENUM) {
            if (!node.isTextual() || (rule.getComparisonOperator() != RuleComparisonOperator.EQ
                    && rule.getComparisonOperator() != RuleComparisonOperator.NEQ)) return null;
            String value = node.asText().trim().toUpperCase(Locale.ROOT);
            if (!definition.supportsEnumValue(value)) return null;
            return PredicateValue.enumeration(value);
        }
        BigDecimal number = RulePredicateSemantics.numericValue(node);
        if (number == null) return null;
        if (RulePredicateSemantics.decimalValue(rule.getComparisonValue()) == null
                || (rule.getResetValue() != null && RulePredicateSemantics.decimalValue(rule.getResetValue()) == null)) {
            return null;
        }
        return PredicateValue.number(number);
    }

    private boolean isCooldownActive(Rule rule, RuleRuntimeState runtime, Instant now) {
        return rule.getCooldownSeconds() > 0 && runtime.getLastTriggeredAt() != null
                && now.isBefore(runtime.getLastTriggeredAt().plusSeconds(rule.getCooldownSeconds()));
    }

    private Lineage lineageFor(DeviceStateCommittedEvent event) {
        DeviceStateProvenance provenance = event.provenance();
        if (provenance != null && provenance.correlationStatus() == DeviceStateCorrelationStatus.CORRELATED
                && validUuid(provenance.causalChainId()) && provenance.sceneExecutionId() != null) {
            int sourceDepth = provenance.automationDepth() == null ? 0 : provenance.automationDepth();
            Long parent = provenance.originType() == AutomationOriginType.RULE
                    ? provenance.originRuleExecutionId() : null;
            return new Lineage(provenance.causalChainId(), sourceDepth + 1, parent);
        }
        return new Lineage(AutomationContext.newCausalChainId(), 1, null);
    }

    private boolean isAutomationLoop(Long candidateRuleId, Long parentExecutionId) {
        if (candidateRuleId == null || parentExecutionId == null) return false;
        Set<Long> visited = new HashSet<>();
        Long currentId = parentExecutionId;
        for (int level = 0; level < AutomationContext.MAX_AUTOMATION_DEPTH && currentId != null; level++) {
            if (!visited.add(currentId)) return true;
            RuleExecution ancestor = ruleExecutionRepository.findWithRelationsById(currentId).orElse(null);
            if (ancestor == null) return false;
            if (ancestor.getRule() != null && Objects.equals(ancestor.getRule().getId(), candidateRuleId)) return true;
            currentId = ancestor.getParentRuleExecutionId();
        }
        // A malformed chain longer than the traversal bound fails closed.
        return currentId != null;
    }

    private String triggerSnapshot(Rule rule, DeviceStateCommittedEvent event,
                                   RuleTriggerFieldRegistry.Definition definition,
                                   PredicateValue observed, JsonNode observedNode, JsonNode state) {
        ObjectNode snapshot = objectMapper.createObjectNode();
        snapshot.put("ruleId", rule.getId());
        snapshot.put("ruleVersion", rule.getVersion());
        snapshot.put("propertyId", event.propertyId());
        snapshot.put("sourceDeviceId", event.deviceId());
        snapshot.put("sceneId", rule.getScene().getId());
        if (rule.getCreatedByUser() != null) snapshot.put("actorId", rule.getCreatedByUser().getId());
        snapshot.put("deviceId", event.deviceId());
        snapshot.put("deviceKey", event.deviceKey());
        snapshot.put("field", definition.canonicalField());
        snapshot.put("operator", rule.getComparisonOperator().name());
        putExpected(snapshot, rule.getComparisonValue(), definition.valueType());
        JsonNode safeObserved = safeValueNode(observedNode, observed);
        // Keep the historical telemetry snapshot's `value` field while
        // adding the explicit state-transition name for C3 consumers.
        snapshot.set("value", safeObserved.deepCopy());
        snapshot.set("newValue", safeObserved);
        JsonNode previousState = extractState(event.previousStateJson());
        JsonNode previousValue = previousState == null ? null : previousState.get(definition.canonicalField());
        if (previousValue != null && (previousValue.isTextual() || previousValue.isNumber())) {
            snapshot.set("previousValue", previousValue.deepCopy());
        }
        snapshot.put("stateRevision", event.stateRevision());
        snapshot.put("stateReason", event.stateReason() == null ? DeviceStateReason.UNKNOWN.name()
                : event.stateReason().name());
        if (event.provenance() != null && event.provenance().originType() != null) {
            snapshot.put("originType", event.provenance().originType().name());
        }
        try {
            String json = objectMapper.writeValueAsString(snapshot);
            return json.length() <= MAX_TRIGGER_SNAPSHOT_LENGTH
                    ? json : json.substring(0, MAX_TRIGGER_SNAPSHOT_LENGTH);
        } catch (JsonProcessingException failure) {
            return "{\"field\":\"" + definition.canonicalField() + "\"}";
        }
    }

    private void putExpected(ObjectNode snapshot, String value, RuleValueType type) {
        if (value == null) return;
        if (type == RuleValueType.NUMBER) {
            BigDecimal decimal = RulePredicateSemantics.decimalValue(value);
            if (decimal != null) snapshot.put("expectedValue", decimal);
        } else {
            snapshot.put("expectedValue", value.trim().toUpperCase(Locale.ROOT));
        }
    }

    private JsonNode safeValueNode(JsonNode observedNode, PredicateValue observed) {
        if (observedNode != null && (observedNode.isTextual() || observedNode.isNumber())) {
            return observedNode.deepCopy();
        }
        return observed.numericValue() == null ? objectMapper.getNodeFactory().textNode(observed.persistedValue())
                : objectMapper.getNodeFactory().numberNode(observed.numericValue());
    }

    private JsonNode extractState(String json) {
        if (json == null || json.isBlank()) return null;
        try {
            JsonNode root = objectMapper.readTree(json);
            if (root == null || !root.isObject()) return null;
            JsonNode nested = root.get("state");
            return nested != null && nested.isObject() ? nested : root;
        } catch (JsonProcessingException | RuntimeException malformed) {
            return null;
        }
    }

    private void emitRealtime(RuleExecution execution) {
        if (ruleRealtimeEventService != null) ruleRealtimeEventService.emitRuleExecutionAfterCommit(execution);
    }

    private long safeRevision(Long revision) {
        return revision == null || revision < 0 ? 0L : revision;
    }

    private long safeSequence(Long sequence) {
        return sequence == null || sequence < 0 ? 0L : sequence;
    }

    private boolean validUuid(String value) {
        if (value == null || value.isBlank()) return false;
        try {
            java.util.UUID.fromString(value);
            return true;
        } catch (IllegalArgumentException invalid) {
            return false;
        }
    }

    private record Lineage(String chainId, int depth, Long parentRuleExecutionId) { }

    private record PredicateValue(String persistedValue, BigDecimal numericValue, String enumValue) {
        static PredicateValue number(BigDecimal value) {
            return new PredicateValue(value.stripTrailingZeros().toPlainString(), value, null);
        }

        static PredicateValue enumeration(String value) {
            return new PredicateValue(value, null, value);
        }

        boolean matches(RuleComparisonOperator operator, String expected) {
            if (numericValue != null) {
                BigDecimal threshold = RulePredicateSemantics.decimalValue(expected);
                return threshold != null && RulePredicateSemantics.matches(operator, numericValue, threshold);
            }
            String normalizedExpected = expected == null ? "" : expected.trim().toUpperCase(Locale.ROOT);
            return RulePredicateSemantics.matchesEnum(operator, enumValue, normalizedExpected);
        }
    }
}
