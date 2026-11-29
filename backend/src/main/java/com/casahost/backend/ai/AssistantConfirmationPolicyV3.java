package com.casahost.backend.ai;

import java.util.Locale;
import java.util.Set;

/**
 * Spring-owned risk policy for the active semantic Assistant path.
 * Provider classifications are advisory; this policy is evaluated after
 * Spring has resolved and authorized the concrete resources.
 */
public final class AssistantConfirmationPolicyV3 {
    public static final String VERSION = "assistant_confirmation_policy_v3";
    private static final Set<String> LOW_RISK_DEVICE_ACTIONS = Set.of(
            "TURN_ON", "TURN_OFF", "OPEN", "CLOSE", "SET_BRIGHTNESS", "SET_POSITION",
            "SET_TEMPERATURE", "SET_MODE", "SET_FAN_SPEED");

    private AssistantConfirmationPolicyV3() { }

    public static Decision classifyDevice(String action, boolean temporal, boolean bulk) {
        String normalized = action == null ? "" : action.trim().toUpperCase(Locale.ROOT);
        if ("UNLOCK".equals(normalized)) return Decision.BLOCKED;
        if ("GUEST_ACCESS".equals(normalized)) return Decision.CONFIRMATION_REQUIRED;
        if (temporal || bulk || !LOW_RISK_DEVICE_ACTIONS.contains(normalized)) return Decision.CONFIRMATION_REQUIRED;
        return Decision.NO_CONFIRMATION_REQUIRED;
    }

    public static Decision classifyWorkflow(boolean allStepsLowRisk, boolean containsPersistentOrSensitiveStep) {
        return allStepsLowRisk && !containsPersistentOrSensitiveStep
                ? Decision.NO_CONFIRMATION_REQUIRED : Decision.CONFIRMATION_REQUIRED;
    }

    public enum Decision { NO_CONFIRMATION_REQUIRED, CONFIRMATION_REQUIRED, BLOCKED }
}
