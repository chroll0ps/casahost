
package com.casahost.backend.rules.service;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.rules.entity.RuleComparisonOperator;
import com.casahost.backend.rules.entity.RuleConditionNodeType;
import com.casahost.backend.rules.entity.RuleConditionSourceType;
import com.casahost.backend.rules.entity.RuleTriggerType;
import com.casahost.backend.rules.entity.RuleValueType;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Strict structural/type validation and canonicalization for C2C trees.
 * Device/property ownership is deliberately validated by RuleService in one
 * batch query after this class has collected the referenced source IDs.
 */
@Component
public class RuleConditionTreeValidator {

    public static final int MAX_DEPTH = 8;
    public static final int MAX_NODES = 64;
    public static final int MAX_CHILDREN = 16;
    public static final int MAX_SERIALIZED_BYTES = 16 * 1024;

    private final ObjectMapper objectMapper;

    public RuleConditionTreeValidator(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    public ValidationResult validate(JsonNode input) {
        if (input == null || input.isNull()) return ValidationResult.empty();
        List<Leaf> leaves = new ArrayList<>();
        Counter counter = new Counter();
        JsonNode canonical = normalize(input, 0, counter, leaves);
        try {
            String json = objectMapper.writeValueAsString(canonical);
            if (json.getBytes(StandardCharsets.UTF_8).length > MAX_SERIALIZED_BYTES) {
                throw invalid("Condition tree is too large", "RULE_CONDITION_TREE_TOO_LARGE");
            }
            return new ValidationResult(json, canonical, List.copyOf(leaves));
        } catch (JsonProcessingException ex) {
            throw invalid("Condition tree could not be serialized", "INVALID_RULE_CONDITION_TREE");
        }
    }

    private JsonNode normalize(JsonNode node, int depth, Counter counter, List<Leaf> leaves) {
        if (node == null || !node.isObject()) {
            throw invalid("Condition node must be an object", "INVALID_RULE_CONDITION_NODE");
        }
        if (depth > MAX_DEPTH) {
            throw invalid("Condition tree depth exceeds 8", "RULE_CONDITION_TREE_TOO_DEEP");
        }
        if (++counter.nodes > MAX_NODES) {
            throw invalid("Condition tree contains too many nodes", "RULE_CONDITION_TREE_TOO_LARGE");
        }

        String typeText = text(node, "type", true).toUpperCase(Locale.ROOT);
        RuleConditionNodeType type;
        try {
            type = RuleConditionNodeType.valueOf(typeText);
        } catch (IllegalArgumentException ex) {
            throw invalid("Unknown condition node type", "INVALID_RULE_CONDITION_NODE_TYPE");
        }

        return switch (type) {
            case AND, OR -> normalizeGroup(node, type, depth, counter, leaves);
            case NOT -> normalizeNot(node, depth, counter, leaves);
            case PREDICATE -> normalizePredicate(node, leaves);
        };
    }

    private JsonNode normalizeGroup(JsonNode node, RuleConditionNodeType type, int depth,
                                    Counter counter, List<Leaf> leaves) {
        requireFields(node, Set.of("type", "children"));
        JsonNode childrenNode = node.get("children");
        if (childrenNode == null || !childrenNode.isArray()
                || childrenNode.size() < 2 || childrenNode.size() > MAX_CHILDREN) {
            throw invalid(type + " requires 2 to 16 children", "INVALID_RULE_CONDITION_CARDINALITY");
        }
        ArrayNode children = objectMapper.createArrayNode();
        for (JsonNode child : childrenNode) children.add(normalize(child, depth + 1, counter, leaves));
        ObjectNode canonical = objectMapper.createObjectNode();
        canonical.put("type", type.name());
        canonical.set("children", children);
        return canonical;
    }

    private JsonNode normalizeNot(JsonNode node, int depth, Counter counter, List<Leaf> leaves) {
        requireFields(node, Set.of("type", "child"));
        JsonNode child = node.get("child");
        if (child == null || child.isNull()) {
            throw invalid("NOT requires exactly one child", "INVALID_RULE_CONDITION_CARDINALITY");
        }
        ObjectNode canonical = objectMapper.createObjectNode();
        canonical.put("type", RuleConditionNodeType.NOT.name());
        canonical.set("child", normalize(child, depth + 1, counter, leaves));
        return canonical;
    }

    private JsonNode normalizePredicate(JsonNode node, List<Leaf> leaves) {
        requireFields(node, Set.of("type", "sourceType", "sourceDeviceId", "field", "operator", "value"));
        String sourceTypeText = text(node, "sourceType", true).toUpperCase(Locale.ROOT);
        RuleConditionSourceType sourceType;
        try {
            sourceType = RuleConditionSourceType.valueOf(sourceTypeText);
        } catch (IllegalArgumentException ex) {
            throw invalid("Unknown condition source type", "INVALID_RULE_CONDITION_SOURCE");
        }
        JsonNode idNode = node.get("sourceDeviceId");
        if (idNode == null || !idNode.canConvertToLong() || idNode.longValue() <= 0) {
            throw invalid("Condition source device is invalid", "INVALID_RULE_CONDITION_SOURCE");
        }
        String requestedField = text(node, "field", true);
        RuleTriggerType triggerType = sourceType == RuleConditionSourceType.DEVICE_STATE
                ? RuleTriggerType.DEVICE_STATE_CHANGED : RuleTriggerType.TELEMETRY_THRESHOLD;
        RuleTriggerFieldRegistry.Definition definition = RuleTriggerFieldRegistry.find(triggerType, requestedField)
                .orElseThrow(() -> invalid("Condition field is not supported", "UNSUPPORTED_RULE_CONDITION_FIELD"));
        String operatorText = text(node, "operator", true).toUpperCase(Locale.ROOT);
        RuleComparisonOperator operator;
        try {
            operator = RuleComparisonOperator.valueOf(operatorText);
        } catch (IllegalArgumentException ex) {
            throw invalid("Condition operator is invalid", "INVALID_RULE_CONDITION_OPERATOR");
        }
        if (definition.valueType() == RuleValueType.ENUM
                && operator != RuleComparisonOperator.EQ && operator != RuleComparisonOperator.NEQ) {
            throw invalid("Enum conditions require EQ or NEQ", "INVALID_RULE_CONDITION_OPERATOR");
        }
        if (sourceType == RuleConditionSourceType.TELEMETRY
                && definition.valueType() == RuleValueType.NUMBER
                && (operator == RuleComparisonOperator.EQ || operator == RuleComparisonOperator.NEQ)) {
            throw invalid("Telemetry conditions require a numeric threshold operator",
                    "INVALID_RULE_CONDITION_OPERATOR");
        }
        JsonNode value = node.get("value");
        JsonNode canonicalValue = canonicalValue(definition, value);
        ObjectNode canonical = objectMapper.createObjectNode();
        canonical.put("type", RuleConditionNodeType.PREDICATE.name());
        canonical.put("sourceType", sourceType.name());
        canonical.put("sourceDeviceId", idNode.longValue());
        canonical.put("field", definition.canonicalField());
        canonical.put("operator", operator.name());
        canonical.set("value", canonicalValue);
        leaves.add(new Leaf(sourceType, idNode.longValue(), definition, operator, canonicalValue));
        return canonical;
    }

    private JsonNode canonicalValue(RuleTriggerFieldRegistry.Definition definition, JsonNode value) {
        if (value == null || value.isNull()) {
            throw invalid("Condition value is required", "INVALID_RULE_CONDITION_VALUE");
        }
        return switch (definition.valueType()) {
            case NUMBER -> {
                if (!value.isNumber() || !Double.isFinite(value.doubleValue())) {
                    throw invalid("Condition value must be numeric", "INVALID_RULE_CONDITION_VALUE");
                }
                BigDecimal decimal = value.decimalValue();
                if (decimal.scale() > 12 || decimal.precision() > 24) {
                    throw invalid("Condition numeric value is out of range", "INVALID_RULE_CONDITION_VALUE");
                }
                if (Set.of("brightness", "position", "gasLevelPercent")
                        .contains(definition.canonicalField())
                        && (decimal.compareTo(BigDecimal.ZERO) < 0
                        || decimal.compareTo(BigDecimal.valueOf(100)) > 0)) {
                    throw invalid("Condition value must be between 0 and 100",
                            "INVALID_RULE_CONDITION_VALUE");
                }
                yield objectMapper.getNodeFactory().numberNode(decimal.stripTrailingZeros());
            }
            case ENUM -> {
                String normalized;
                if (value.isBoolean()) {
                    normalized = value.booleanValue() ? "ON" : "OFF";
                } else if (value.isTextual()) {
                    normalized = value.textValue().trim().toUpperCase(Locale.ROOT);
                } else {
                    throw invalid("Condition value must be an enum", "INVALID_RULE_CONDITION_VALUE");
                }
                if (!definition.supportsEnumValue(normalized)) {
                    throw invalid("Condition enum value is not supported", "INVALID_RULE_CONDITION_VALUE");
                }
                yield objectMapper.getNodeFactory().textNode(normalized);
            }
            case BOOLEAN -> {
                if (!value.isBoolean()) {
                    throw invalid("Condition value must be boolean", "INVALID_RULE_CONDITION_VALUE");
                }
                yield value.deepCopy();
            }
        };
    }

    private void requireFields(JsonNode node, Set<String> allowed) {
        Iterator<String> names = node.fieldNames();
        while (names.hasNext()) {
            if (!allowed.contains(names.next())) {
                throw invalid("Unknown condition field", "UNKNOWN_RULE_CONDITION_FIELD");
            }
        }
    }

    private String text(JsonNode node, String field, boolean required) {
        JsonNode value = node.get(field);
        if (value == null || !value.isTextual() || (required && value.textValue().isBlank())) {
            throw invalid("Condition " + field + " is invalid", "INVALID_RULE_CONDITION_NODE");
        }
        return value.textValue().trim();
    }

    private CustomException invalid(String message, String code) {
        return new CustomException(message, HttpStatus.UNPROCESSABLE_ENTITY, code);
    }

    public record ValidationResult(String canonicalJson, JsonNode canonicalTree, List<Leaf> leaves) {
        static ValidationResult empty() {
            return new ValidationResult(null, null, Collections.emptyList());
        }

        public boolean present() {
            return canonicalJson != null;
        }
    }

    public record Leaf(RuleConditionSourceType sourceType,
                       Long sourceDeviceId,
                       RuleTriggerFieldRegistry.Definition definition,
                       RuleComparisonOperator operator,
                       JsonNode value) {
    }

    private static final class Counter {
        private int nodes;
    }
}
