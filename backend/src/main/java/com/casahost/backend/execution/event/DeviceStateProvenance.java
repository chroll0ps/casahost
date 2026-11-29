package com.casahost.backend.execution.event;

import com.casahost.backend.automation.AutomationOriginType;

import java.util.UUID;

/**
 * Immutable, server-validated lineage snapshot for a committed device STATE.
 * It is internal event data; public MQTT/Owner DTOs must not bind these
 * fields as trusted input.
 */
public record DeviceStateProvenance(
        DeviceStateCorrelationStatus correlationStatus,
        String requestId,
        Long deviceCommandId,
        Long sceneExecutionId,
        AutomationOriginType originType,
        String causalChainId,
        Integer automationDepth,
        Long originScheduleRunId,
        Long originRuleExecutionId) {

    public DeviceStateProvenance {
        if (correlationStatus == null) {
            throw new IllegalArgumentException("State correlation status is required");
        }
        if (requestId != null && (requestId.isBlank() || requestId.length() > 64)) {
            throw new IllegalArgumentException("State requestId is invalid");
        }
        requirePositive("Device command", deviceCommandId);
        requirePositive("Scene execution", sceneExecutionId);
        requirePositive("Schedule run", originScheduleRunId);
        requirePositive("Rule execution", originRuleExecutionId);
        if (automationDepth != null && (automationDepth < 0 || automationDepth > 8)) {
            throw new IllegalArgumentException("Automation depth is invalid");
        }
        if (causalChainId != null) {
            if (causalChainId.isBlank() || causalChainId.length() > 128) {
                throw new IllegalArgumentException("Automation causal chain is invalid");
            }
            try {
                UUID.fromString(causalChainId);
            } catch (IllegalArgumentException invalidUuid) {
                throw new IllegalArgumentException("Automation causal chain is invalid", invalidUuid);
            }
        }
        if (correlationStatus != DeviceStateCorrelationStatus.CORRELATED
                && (deviceCommandId != null || sceneExecutionId != null || originType != null
                || causalChainId != null || automationDepth != null || originScheduleRunId != null
                || originRuleExecutionId != null)) {
            throw new IllegalArgumentException("Untrusted state correlation cannot carry lineage");
        }
        if (correlationStatus == DeviceStateCorrelationStatus.CORRELATED && requestId == null) {
            throw new IllegalArgumentException("Correlated state requestId is required");
        }
    }

    public static DeviceStateProvenance uncorrelated() {
        return new DeviceStateProvenance(DeviceStateCorrelationStatus.UNCORRELATED,
                null, null, null, null, null, null, null, null);
    }

    public static DeviceStateProvenance invalid(String requestId) {
        String bounded = requestId == null || requestId.isBlank() ? null
                : requestId.length() <= 64 ? requestId : requestId.substring(0, 64);
        return new DeviceStateProvenance(DeviceStateCorrelationStatus.INVALID_CORRELATION,
                bounded, null, null, null, null, null, null, null);
    }

    public static DeviceStateProvenance correlated(String requestId,
                                                    Long deviceCommandId,
                                                    Long sceneExecutionId,
                                                    AutomationOriginType originType,
                                                    String causalChainId,
                                                    Integer automationDepth,
                                                    Long originScheduleRunId,
                                                    Long originRuleExecutionId) {
        return new DeviceStateProvenance(DeviceStateCorrelationStatus.CORRELATED,
                requestId, deviceCommandId, sceneExecutionId, originType, causalChainId,
                automationDepth, originScheduleRunId, originRuleExecutionId);
    }

    private static void requirePositive(String label, Long value) {
        if (value != null && value <= 0) {
            throw new IllegalArgumentException(label + " is invalid");
        }
    }
}
