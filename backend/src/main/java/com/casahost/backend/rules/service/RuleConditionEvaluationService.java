package com.casahost.backend.rules.service;

import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.execution.entity.DeviceOperationalState;
import com.casahost.backend.execution.event.DeviceStateCommittedEvent;
import com.casahost.backend.rules.entity.Rule;
import com.casahost.backend.rules.entity.RuleComparisonOperator;
import com.casahost.backend.rules.entity.RuleConditionNodeType;
import com.casahost.backend.rules.entity.RuleConditionSourceType;
import com.casahost.backend.rules.entity.RuleValueType;
import com.casahost.backend.rules.event.TelemetryCommittedEvent;
import com.casahost.backend.execution.repository.DeviceOperationalStateRepository;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/** Evaluates a Rule's optional, current-value C2C condition tree. */
@Slf4j
@Service
@RequiredArgsConstructor
public class RuleConditionEvaluationService {

    private static final int MAX_SNAPSHOT_BYTES = 1_800;

    private final ObjectMapper objectMapper;
    private final RuleConditionTreeValidator treeValidator;
    private final ControllableDeviceRepository controllableDeviceRepository;
    private final DeviceOperationalStateRepository deviceOperationalStateRepository;

    public Evaluation evaluate(Rule rule, DeviceStateCommittedEvent stateEvent,
                                TelemetryCommittedEvent telemetryEvent) {
        // SQL NULL is the sole legacy representation for "no conditions".
        // Any present value, including blank/corrupt text, must fail closed.
        if (rule == null || rule.getConditionTree() == null) {
            return Evaluation.allSatisfied();
        }

        final RuleConditionTreeValidator.ValidationResult validation;
        try {
            validation = treeValidator.validate(objectMapper.readTree(rule.getConditionTree()));
        } catch (Exception invalid) {
            return Evaluation.invalidConfiguration();
        }
        // The public API stores a missing tree as SQL NULL.  A non-blank
        // persisted value that parses as JSON null is therefore corrupted
        // configuration, not an implicit "no conditions" rule.
        if (!validation.present()) return Evaluation.invalidConfiguration();

        final Map<Long, ControllableDevice> devices;
        final Map<Long, DeviceOperationalState> states;
        try {
            devices = loadDevices(validation.leaves());
            states = loadStates(validation.leaves());
        } catch (RuntimeException unavailable) {
            log.warn("Condition source snapshot unavailable ruleId={} errorType={}",
                    rule.getId(), unavailable.getClass().getSimpleName());
            return new Evaluation(ConditionResult.UNKNOWN, unavailableSnapshot(validation.leaves()),
                    "CONDITION_VALUE_UNAVAILABLE", false);
        }
        TriggerOverlay overlay = TriggerOverlay.from(stateEvent, telemetryEvent, objectMapper);
        EvaluationContext context = new EvaluationContext(rule, devices, states, overlay);
        ArrayNode leaves = objectMapper.createArrayNode();
        ConditionResult result = evaluateNode(validation.canonicalTree(), context, leaves);
        String snapshot = snapshot(result, leaves);
        String failure = result == ConditionResult.TRUE ? null
                : result == ConditionResult.UNKNOWN ? "CONDITION_VALUE_UNAVAILABLE" : "CONDITIONS_NOT_MET";
        return new Evaluation(result, snapshot, failure, false);
    }

    /** Adds the bounded condition summary to the existing trigger snapshot. */
    public String mergeIntoTriggerSnapshot(String triggerSnapshot, String conditionSnapshot) {
        if (conditionSnapshot == null || conditionSnapshot.isBlank()) return triggerSnapshot;
        try {
            JsonNode trigger = objectMapper.readTree(triggerSnapshot);
            JsonNode condition = objectMapper.readTree(conditionSnapshot);
            if (trigger == null || !trigger.isObject() || condition == null || !condition.isObject()) {
                return triggerSnapshot;
            }
            ObjectNode merged = (ObjectNode) trigger;
            if (condition.has("conditionResult")) merged.set("conditionResult", condition.get("conditionResult"));
            if (condition.has("evaluatedLeaves")) merged.set("evaluatedLeaves", condition.get("evaluatedLeaves"));
            if (condition.has("configurationInvalid")) merged.set("configurationInvalid", condition.get("configurationInvalid"));
            String json = objectMapper.writeValueAsString(merged);
            if (json.length() <= 2_000) return json;
            // Keep the persisted snapshot valid JSON while bounding history.
            if (merged.has("evaluatedLeaves") && merged.get("evaluatedLeaves").isArray()) {
                ArrayNode leaves = (ArrayNode) merged.get("evaluatedLeaves");
                while (json.length() > 2_000 && leaves.size() > 0) {
                    leaves.remove(leaves.size() - 1);
                    json = objectMapper.writeValueAsString(merged);
                }
            }
            return json.length() <= 2_000 ? json : "{\"conditionResult\":\"UNKNOWN\"}";
        } catch (Exception ignored) {
            return triggerSnapshot;
        }
    }

    private Map<Long, ControllableDevice> loadDevices(List<RuleConditionTreeValidator.Leaf> leaves) {
        Set<Long> ids = new HashSet<>();
        for (RuleConditionTreeValidator.Leaf leaf : leaves) ids.add(leaf.sourceDeviceId());
        return controllableDeviceRepository.findAllById(ids).stream()
                .collect(java.util.stream.Collectors.toMap(ControllableDevice::getId, d -> d,
                        (left, right) -> left));
    }

    private Map<Long, DeviceOperationalState> loadStates(List<RuleConditionTreeValidator.Leaf> leaves) {
        List<Long> ids = leaves.stream().map(RuleConditionTreeValidator.Leaf::sourceDeviceId).distinct().toList();
        if (ids.isEmpty()) return Map.of();
        return deviceOperationalStateRepository.findByControllableDeviceIdIn(ids).stream()
                .collect(java.util.stream.Collectors.toMap(DeviceOperationalState::getControllableDeviceId,
                        state -> state, (left, right) -> left));
    }

    private ConditionResult evaluateNode(JsonNode node, EvaluationContext context, ArrayNode leafSnapshots) {
        String type = node.path("type").asText("");
        return switch (type) {
            case "AND" -> {
                boolean unknown = false;
                boolean falseResult = false;
                for (JsonNode child : node.withArray("children")) {
                    ConditionResult childResult = evaluateNode(child, context, leafSnapshots);
                    if (childResult == ConditionResult.FALSE) falseResult = true;
                    if (childResult == ConditionResult.UNKNOWN) unknown = true;
                }
                yield falseResult ? ConditionResult.FALSE : (unknown ? ConditionResult.UNKNOWN : ConditionResult.TRUE);
            }
            case "OR" -> {
                boolean unknown = false;
                boolean trueResult = false;
                for (JsonNode child : node.withArray("children")) {
                    ConditionResult childResult = evaluateNode(child, context, leafSnapshots);
                    if (childResult == ConditionResult.TRUE) trueResult = true;
                    if (childResult == ConditionResult.UNKNOWN) unknown = true;
                }
                yield trueResult ? ConditionResult.TRUE : (unknown ? ConditionResult.UNKNOWN : ConditionResult.FALSE);
            }
            case "NOT" -> invert(evaluateNode(node.get("child"), context, leafSnapshots));
            case "PREDICATE" -> evaluateLeaf(node, context, leafSnapshots);
            default -> ConditionResult.UNKNOWN;
        };
    }

    private ConditionResult evaluateLeaf(JsonNode node, EvaluationContext context, ArrayNode leafSnapshots) {
        String sourceTypeText = node.path("sourceType").asText("");
        RuleConditionSourceType sourceType;
        try {
            sourceType = RuleConditionSourceType.valueOf(sourceTypeText);
        } catch (IllegalArgumentException invalid) {
            return appendUnknown(node, leafSnapshots, null);
        }
        Long sourceDeviceId = node.path("sourceDeviceId").canConvertToLong()
                ? node.path("sourceDeviceId").longValue() : null;
        String field = node.path("field").asText(null);
        RuleComparisonOperator operator;
        try {
            operator = RuleComparisonOperator.valueOf(node.path("operator").asText("").toUpperCase());
        } catch (IllegalArgumentException invalid) {
            return appendUnknown(node, leafSnapshots, null);
        }
        ControllableDevice device = sourceDeviceId == null ? null : context.devices().get(sourceDeviceId);
        Long rulePropertyId = context.rule().getProperty() == null ? null : context.rule().getProperty().getId();
        if (device == null || device.getConfigurationStatus() != ConfigurationStatus.ACTIVE
                || rulePropertyId == null || !Objects.equals(device.getPropertyId(), rulePropertyId)) {
            return appendUnknown(node, leafSnapshots, null);
        }
        RuleTriggerFieldRegistry.Definition definition = RuleTriggerFieldRegistry.find(
                sourceType == RuleConditionSourceType.DEVICE_STATE
                        ? com.casahost.backend.rules.entity.RuleTriggerType.DEVICE_STATE_CHANGED
                        : com.casahost.backend.rules.entity.RuleTriggerType.TELEMETRY_THRESHOLD, field).orElse(null);
        if (definition == null || !definition.supportsDeviceType(device.getDeviceType())) {
            return appendUnknown(node, leafSnapshots, null);
        }
        // Capability configuration can change after Rule creation. Treat a
        // source that no longer exposes the required telemetry capability as
        // unavailable instead of evaluating a stale value.
        if (sourceType == RuleConditionSourceType.TELEMETRY
                && (definition.requiredCapability() == null || device.getCapabilities() == null
                || device.getCapabilities().stream()
                .filter(Objects::nonNull)
                .map(com.casahost.backend.devices.entity.DeviceCapability::getCapabilityCode)
                .noneMatch(definition.requiredCapability()::equals))) {
            return appendUnknown(node, leafSnapshots, sourceDeviceId);
        }
        JsonNode values = context.valuesFor(sourceType, sourceDeviceId, definition, objectMapper);
        JsonNode actual = values == null ? null : values.get(definition.canonicalField());
        ConditionResult result = compare(definition.valueType(), operator, actual, node.get("value"));
        ObjectNode snapshot = objectMapper.createObjectNode();
        snapshot.put("sourceType", sourceType.name());
        snapshot.put("sourceDeviceId", sourceDeviceId);
        snapshot.put("field", definition.canonicalField());
        snapshot.put("operator", operator.name());
        snapshot.set("expectedValue", node.get("value").deepCopy());
        if (actual != null && (actual.isTextual() || actual.isNumber() || actual.isBoolean())) {
            snapshot.set("actualValue", actual.deepCopy());
        }
        snapshot.put("result", result.name());
        leafSnapshots.add(snapshot);
        return result;
    }

    private ConditionResult appendUnknown(JsonNode node, ArrayNode leafSnapshots, Long sourceDeviceId) {
        ObjectNode snapshot = objectMapper.createObjectNode();
        if (sourceDeviceId != null) snapshot.put("sourceDeviceId", sourceDeviceId);
        if (node.has("sourceType")) snapshot.put("sourceType", node.path("sourceType").asText("UNKNOWN"));
        if (node.has("field")) snapshot.put("field", node.path("field").asText(""));
        if (node.has("operator") && node.path("operator").isTextual()) {
            snapshot.put("operator", node.path("operator").asText().toUpperCase(java.util.Locale.ROOT));
        }
        JsonNode expected = node.get("value");
        if (expected != null && (expected.isTextual() || expected.isNumber() || expected.isBoolean())) {
            snapshot.set("expectedValue", expected.deepCopy());
        }
        snapshot.put("result", ConditionResult.UNKNOWN.name());
        leafSnapshots.add(snapshot);
        return ConditionResult.UNKNOWN;
    }

    private String unavailableSnapshot(List<RuleConditionTreeValidator.Leaf> leaves) {
        ArrayNode snapshots = objectMapper.createArrayNode();
        for (RuleConditionTreeValidator.Leaf leaf : leaves) {
            ObjectNode snapshot = objectMapper.createObjectNode();
            snapshot.put("sourceType", leaf.sourceType().name());
            snapshot.put("sourceDeviceId", leaf.sourceDeviceId());
            snapshot.put("field", leaf.definition().canonicalField());
            snapshot.put("operator", leaf.operator().name());
            snapshot.set("expectedValue", leaf.value().deepCopy());
            snapshot.put("result", ConditionResult.UNKNOWN.name());
            snapshots.add(snapshot);
        }
        return snapshot(ConditionResult.UNKNOWN, snapshots);
    }

    private ConditionResult compare(RuleValueType valueType, RuleComparisonOperator operator,
                                    JsonNode actual, JsonNode expected) {
        if (actual == null || expected == null) return ConditionResult.UNKNOWN;
        if (valueType == RuleValueType.NUMBER) {
            BigDecimal actualNumber = RulePredicateSemantics.numericValue(actual);
            BigDecimal expectedNumber = RulePredicateSemantics.numericValue(expected);
            if (expectedNumber == null) expectedNumber = expected.isTextual()
                    ? RulePredicateSemantics.decimalValue(expected.asText()) : null;
            if (actualNumber == null || expectedNumber == null) return ConditionResult.UNKNOWN;
            return RulePredicateSemantics.matches(operator, actualNumber, expectedNumber)
                    ? ConditionResult.TRUE : ConditionResult.FALSE;
        }
        if (valueType == RuleValueType.ENUM && actual.isTextual() && expected.isTextual()) {
            String actualText = actual.asText().trim().toUpperCase();
            String expectedText = expected.asText().trim().toUpperCase();
            return RulePredicateSemantics.matchesEnum(operator, actualText, expectedText)
                    ? ConditionResult.TRUE : ConditionResult.FALSE;
        }
        if (valueType == RuleValueType.BOOLEAN && actual.isBoolean() && expected.isBoolean()) {
            boolean equal = actual.booleanValue() == expected.booleanValue();
            return (operator == RuleComparisonOperator.EQ ? equal : !equal)
                    ? ConditionResult.TRUE : ConditionResult.FALSE;
        }
        return ConditionResult.UNKNOWN;
    }

    private ConditionResult invert(ConditionResult result) {
        return switch (result) {
            case TRUE -> ConditionResult.FALSE;
            case FALSE -> ConditionResult.TRUE;
            case UNKNOWN -> ConditionResult.UNKNOWN;
        };
    }

    private String snapshot(ConditionResult result, ArrayNode leaves) {
        ObjectNode root = objectMapper.createObjectNode();
        root.put("conditionResult", result.name());
        root.set("evaluatedLeaves", leaves);
        try {
            String json = objectMapper.writeValueAsString(root);
            while (json.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > MAX_SNAPSHOT_BYTES
                    && leaves.size() > 0) {
                leaves.remove(leaves.size() - 1);
                json = objectMapper.writeValueAsString(root);
            }
            return json;
        } catch (JsonProcessingException ignored) {
            return "{\"conditionResult\":\"" + result.name() + "\"}";
        }
    }

    public enum ConditionResult { TRUE, FALSE, UNKNOWN }

    public record Evaluation(ConditionResult result, String snapshotJson,
                             String failureCode, boolean configurationInvalid) {
        static Evaluation allSatisfied() { return new Evaluation(ConditionResult.TRUE, null, null, false); }
        static Evaluation invalidConfiguration() {
            return new Evaluation(ConditionResult.UNKNOWN,
                    "{\"conditionResult\":\"UNKNOWN\",\"configurationInvalid\":true}",
                    "CONDITION_CONFIGURATION_INVALID", true);
        }
        public boolean satisfied() { return result == ConditionResult.TRUE && !configurationInvalid; }
    }

    private record EvaluationContext(Rule rule, Map<Long, ControllableDevice> devices,
                                     Map<Long, DeviceOperationalState> states,
                                     TriggerOverlay overlay) {
        JsonNode valuesFor(RuleConditionSourceType sourceType, Long deviceId,
                           RuleTriggerFieldRegistry.Definition definition, ObjectMapper mapper) {
            // A matching committed event is authoritative for its source.
            // Do not fall back to an older DB value when the event snapshot
            // is partial; the missing field must remain UNKNOWN for this
            // trigger evaluation.
            if (overlay.matches(sourceType, deviceId)) return overlay.values();
            DeviceOperationalState state = states.get(deviceId);
            if (state == null) return null;
            String raw = sourceType == RuleConditionSourceType.DEVICE_STATE
                    ? state.getStatePayload() : state.getLatestTelemetry();
            return sourceType == RuleConditionSourceType.DEVICE_STATE
                    ? extractState(raw, mapper) : extractTelemetry(raw, mapper);
        }

        private static JsonNode extractState(String raw, ObjectMapper mapper) {
            return extractObject(raw, mapper, "state");
        }
        private static JsonNode extractTelemetry(String raw, ObjectMapper mapper) {
            return extractObject(raw, mapper, "telemetry");
        }
        private static JsonNode extractObject(String raw, ObjectMapper mapper, String nestedName) {
            if (raw == null || raw.isBlank()) return null;
            try {
                JsonNode root = mapper.readTree(raw);
                if (root == null || !root.isObject()) return null;
                JsonNode nested = root.get(nestedName);
                return nested != null && nested.isObject() ? nested : root;
            } catch (Exception ignored) {
                return null;
            }
        }
    }

    private record TriggerOverlay(RuleConditionSourceType sourceType, Long deviceId, JsonNode values) {
        static TriggerOverlay from(DeviceStateCommittedEvent stateEvent,
                                   TelemetryCommittedEvent telemetryEvent, ObjectMapper mapper) {
            if (stateEvent != null) {
                return new TriggerOverlay(RuleConditionSourceType.DEVICE_STATE, stateEvent.deviceId(),
                        EvaluationContext.extractState(stateEvent.currentStateJson(), mapper));
            }
            if (telemetryEvent != null) {
                return new TriggerOverlay(RuleConditionSourceType.TELEMETRY, telemetryEvent.deviceId(),
                        EvaluationContext.extractTelemetry(telemetryEvent.telemetryJson(), mapper));
            }
            return new TriggerOverlay(null, null, null);
        }
        boolean matches(RuleConditionSourceType source, Long device) {
            // A matching committed event remains authoritative even when its
            // bounded snapshot is partial or malformed.  Returning true here
            // prevents a fallback to an older database value for the same
            // trigger source; the missing value is evaluated as UNKNOWN.
            return sourceType == source && Objects.equals(deviceId, device);
        }
    }
}
