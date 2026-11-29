package com.casahost.backend.rules.service;

import com.casahost.backend.rules.entity.RuleComparisonOperator;
import com.casahost.backend.rules.entity.RuleConditionState;
import com.fasterxml.jackson.databind.JsonNode;

import java.math.BigDecimal;

/**
 * Shared, side-effect-free predicate semantics for telemetry and device-state
 * Rules. Keeping comparison/reset behavior in one place prevents C2A and C2B
 * from drifting apart.
 */
public final class RulePredicateSemantics {

    private RulePredicateSemantics() {
    }

    public static RuleConditionState transition(RuleConditionState previous,
                                                boolean predicate,
                                                RuleComparisonOperator operator,
                                                BigDecimal observed,
                                                BigDecimal reset) {
        RuleConditionState safePrevious = previous == null
                ? RuleConditionState.UNKNOWN : previous;
        if (safePrevious == RuleConditionState.UNKNOWN || safePrevious == RuleConditionState.FALSE) {
            return predicate ? RuleConditionState.TRUE : RuleConditionState.FALSE;
        }
        boolean resetReached = reset == null
                ? !predicate
                : switch (operator) {
                    case GT, GTE -> observed.compareTo(reset) <= 0;
                    case LT, LTE -> observed.compareTo(reset) >= 0;
                    case EQ, NEQ -> !predicate;
                };
        return resetReached ? RuleConditionState.FALSE : RuleConditionState.TRUE;
    }

    public static boolean matches(RuleComparisonOperator operator,
                                  BigDecimal observed,
                                  BigDecimal threshold) {
        int comparison = observed.compareTo(threshold);
        return switch (operator) {
            case GT -> comparison > 0;
            case GTE -> comparison >= 0;
            case LT -> comparison < 0;
            case LTE -> comparison <= 0;
            case EQ -> comparison == 0;
            case NEQ -> comparison != 0;
        };
    }

    public static boolean matchesEnum(RuleComparisonOperator operator,
                                      String observed,
                                      String expected) {
        boolean equal = observed.equals(expected);
        return operator == RuleComparisonOperator.EQ ? equal
                : operator == RuleComparisonOperator.NEQ && !equal;
    }

    public static BigDecimal numericValue(JsonNode value) {
        if (value == null || !value.isNumber()) {
            return null;
        }
        double asDouble = value.doubleValue();
        if (!Double.isFinite(asDouble)) {
            return null;
        }
        BigDecimal decimal = value.decimalValue();
        return decimal.toPlainString().length() <= 100 ? decimal : null;
    }

    public static BigDecimal decimalValue(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return new BigDecimal(value);
        } catch (NumberFormatException malformed) {
            return null;
        }
    }
}
