package com.casahost.backend.automation;

import java.util.UUID;

/**
 * Immutable, server-generated provenance carried by an execution.  This type
 * is intentionally not part of any public request DTO.
 */
public record AutomationContext(
        AutomationOriginType originType,
        String causalChainId,
        int automationDepth,
        Long originScheduleRunId,
        Long originRuleExecutionId,
        Long parentRuleExecutionId) {

    public static final int MAX_AUTOMATION_DEPTH = 8;

    public AutomationContext {
        if (originType == null) {
            throw new IllegalArgumentException("Automation origin is required");
        }
        if (causalChainId == null || causalChainId.isBlank() || causalChainId.length() > 128) {
            throw new IllegalArgumentException("Automation causal chain is invalid");
        }
        try {
            UUID.fromString(causalChainId);
        } catch (IllegalArgumentException invalidUuid) {
            throw new IllegalArgumentException("Automation causal chain is invalid", invalidUuid);
        }
        if (automationDepth < 0 || automationDepth > MAX_AUTOMATION_DEPTH) {
            throw new IllegalArgumentException("Automation depth is invalid");
        }
        if (originScheduleRunId != null && originScheduleRunId <= 0) {
            throw new IllegalArgumentException("Schedule origin is invalid");
        }
        if (originRuleExecutionId != null && originRuleExecutionId <= 0) {
            throw new IllegalArgumentException("Rule origin is invalid");
        }
        if (parentRuleExecutionId != null && parentRuleExecutionId <= 0) {
            throw new IllegalArgumentException("Rule parent is invalid");
        }
    }

    public static String newCausalChainId() {
        return UUID.randomUUID().toString();
    }

    public static AutomationContext manualRoot() {
        return root(AutomationOriginType.MANUAL, null);
    }

    public static AutomationContext scheduleRoot(Long scheduleRunId) {
        if (scheduleRunId == null || scheduleRunId <= 0) {
            throw new IllegalArgumentException("Schedule run is required");
        }
        return new AutomationContext(AutomationOriginType.SCHEDULE, newCausalChainId(), 0,
                scheduleRunId, null, null);
    }

    public static AutomationContext rule(Long ruleExecutionId, String chainId, Integer depth,
                                         Long parentRuleExecutionId) {
        if (ruleExecutionId == null || ruleExecutionId <= 0) {
            throw new IllegalArgumentException("Rule execution is required");
        }
        String resolvedChain = validUuid(chainId) ? chainId : newCausalChainId();
        int resolvedDepth = depth == null ? 1 : depth;
        return new AutomationContext(AutomationOriginType.RULE, resolvedChain, resolvedDepth,
                null, ruleExecutionId, parentRuleExecutionId);
    }

    private static AutomationContext root(AutomationOriginType type, Long scheduleRunId) {
        return new AutomationContext(type, newCausalChainId(), 0, scheduleRunId, null, null);
    }

    private static boolean validUuid(String value) {
        if (value == null || value.isBlank() || value.length() > 128) {
            return false;
        }
        try {
            UUID.fromString(value);
            return true;
        } catch (IllegalArgumentException invalidUuid) {
            return false;
        }
    }
}
