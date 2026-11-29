package com.casahost.backend.ai;

import java.util.Locale;
import java.util.Set;

/** Central, conservative confirmation policy shared by assistant mutation gates. */
public final class AssistantConfirmationPolicyV2 {
    public static final String VERSION = "assistant_confirmation_policy_v2";
    private static final Set<String> AFFIRMATIVE = Set.of("yes", "y", "oui", "confirm", "confirmed", "ah", "wakha", "نعم", "أكد", "اكد", "آه", "اه");
    private static final Set<String> NEGATIVE = Set.of("no", "non", "cancel", "annule", "mabghitch", "لا", "خليه");

    private AssistantConfirmationPolicyV2() { }

    public static boolean requiresConfirmation(AssistantCapability capability) {
        return capability == AssistantCapability.DEVICE_ACTION
                || capability == AssistantCapability.CREATE_SCHEDULE
                || capability == AssistantCapability.CREATE_SCENE
                || capability == AssistantCapability.MULTI_STEP_WORKFLOW;
    }

    public static Outcome interpret(String text) {
        String normalized = text == null ? "" : text.trim().toLowerCase(Locale.ROOT).replaceAll("\\s+", " ");
        if (AFFIRMATIVE.contains(normalized)) return Outcome.CONFIRMED;
        if (NEGATIVE.contains(normalized)) return Outcome.CANCELLED;
        return Outcome.AMBIGUOUS;
    }

    public enum Outcome { CONFIRMED, CANCELLED, AMBIGUOUS }
}
