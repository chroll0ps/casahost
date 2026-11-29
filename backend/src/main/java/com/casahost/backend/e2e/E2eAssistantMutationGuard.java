package com.casahost.backend.e2e;

import com.casahost.backend.ai.AssistantStructuredContext;
import com.casahost.backend.ml.gateway.MlContracts.AssistantIntent;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * E2E-only, per-conversation mutation envelope. It is an additional test
 * containment guard; normal Spring authorization, resolution, capability,
 * risk, confirmation, and idempotency checks remain in their canonical path.
 */
@Component
@Profile("e2e")
public final class E2eAssistantMutationGuard {
    public enum Mode { DENY_MUTATIONS, PLAN_ONLY, EXACT_DEVICE_ACTION }

    private final Map<UUID, EnvelopeState> envelopes = new ConcurrentHashMap<>();

    public void arm(Envelope envelope) {
        if (envelope == null || envelope.conversationId() == null || envelope.propertyId() == null
                || envelope.mode() == null) throw new IllegalArgumentException("E2E_GUARD_ENVELOPE_INVALID");
        if (envelope.mode() == Mode.EXACT_DEVICE_ACTION
                && (envelope.deviceId() == null || blank(envelope.deviceReference())
                || blank(envelope.resourceType()) || blank(envelope.action())
                || blank(envelope.capability()) || !"LOW".equals(envelope.riskClass())
                || !"NO_CONFIRMATION_REQUIRED".equals(envelope.confirmationPolicy())
                || !upper(envelope.action()).equals(upper(envelope.capability()))
                || envelope.maximumMutations() != 1)) {
            throw new IllegalArgumentException("E2E_GUARD_EXACT_ACTION_INVALID");
        }
        envelopes.put(envelope.conversationId(), new EnvelopeState(envelope));
    }

    public Decision preflight(UUID conversationId, Long propertyId, AssistantIntent intent,
                              AssistantStructuredContext context) {
        EnvelopeState state = envelopes.get(conversationId);
        if (state == null) return Decision.allow("UNARMED");
        Envelope envelope = state.envelope;
        if (envelope.expiresAt() != null && !envelope.expiresAt().isAfter(Instant.now())) {
            return state.reject("ENVELOPE_EXPIRED");
        }
        if (!envelope.propertyId().equals(propertyId)) return state.reject("PROPERTY_MISMATCH");
        if (intent == null) return state.reject("SEMANTIC_PLAN_MISSING");

        String category = upper(intent.intent());
        String action = upper(intent.requestedAction());
        boolean mutationIntent = isMutationIntent(category, action);
        if (envelope.mode() == Mode.DENY_MUTATIONS) {
            return mutationIntent ? state.reject("MUTATION_FORBIDDEN") : Decision.allow("READ_ONLY_ALLOWED");
        }
        if (envelope.mode() == Mode.PLAN_ONLY) {
            boolean planOperation = "SCHEDULE_ACTION_REQUEST".equals(category)
                    && ("CREATE".equals(action) || "UPDATE".equals(action) || "MODIFY".equals(action));
            boolean cancellation = "CANCELLATION".equals(category) || "CANCEL".equals(action);
            boolean clarification = "CLARIFICATION".equals(category) || intent.needsClarification();
            if (planOperation || cancellation || clarification || !mutationIntent) {
                return Decision.allow(planOperation ? "PENDING_PLAN_ONLY" : "NON_EXECUTING_ALLOWED");
            }
            return state.reject("CANONICAL_EXECUTION_FORBIDDEN");
        }

        if (!"DEVICE_ACTION_REQUEST".equals(category)
                || (intent.workflowSteps() != null && !intent.workflowSteps().isEmpty())) {
            return state.reject("EXPECTED_SINGLE_DEVICE_ACTION");
        }
        if (intent.executionAllowed()) return state.reject("MODEL_EXECUTION_FLAG_REJECTED");
        AssistantIntent resolved = context == null ? intent : context.resolveFollowUp(intent);
        if (resolved.needsClarification() || resolved.executionAllowed()) return state.reject("REFERENCE_NOT_RESOLVED");
        if (!normalize(envelope.deviceReference()).equals(normalize(resolved.deviceReference()))) {
            return state.reject("RESOURCE_OUTSIDE_ENVELOPE");
        }
        if (!upper(envelope.action()).equals(upper(resolved.requestedAction()))) {
            return state.reject("ACTION_OUTSIDE_ENVELOPE");
        }
        state.semanticApproved = true;
        return Decision.allow("EXACT_ACTION_MATCH");
    }

    /** Called at the TEST_ONLY simulator after canonical Spring checks. */
    public synchronized void authorizeCanonicalExecution(Long deviceId, Long propertyId, String resourceType,
                                                          String capability, String parametersJson) {
        var active = envelopes.values().stream().toList();
        if (active.isEmpty()) return; // Preserve ordinary E2E simulator behavior when no case envelope is armed.
        if (active.size() != 1) throw new IllegalStateException("E2E_MUTATION_ENVELOPE_AMBIGUOUS");
        EnvelopeState state = active.get(0);
        if (state.envelope.mode() != Mode.EXACT_DEVICE_ACTION || !state.semanticApproved) {
            state.reject("CANONICAL_EXECUTION_FORBIDDEN");
            throw new IllegalStateException("E2E_MUTATION_ENVELOPE_REJECTED");
        }
        Envelope envelope = state.envelope;
        if (state.violation != null) throw new IllegalStateException("E2E_MUTATION_ENVELOPE_REJECTED");
        if (!envelope.deviceId().equals(deviceId)
                || !envelope.propertyId().equals(propertyId)
                || !upper(envelope.resourceType()).equals(upper(resourceType))
                || !upper(envelope.capability()).equals(upper(capability))) {
            state.reject("CANONICAL_TARGET_OUTSIDE_ENVELOPE");
            throw new IllegalStateException("E2E_MUTATION_ENVELOPE_REJECTED");
        }
        String expected = normalizeJson(envelope.parametersJson());
        if (!expected.equals(normalizeJson(parametersJson))) {
            state.reject("CANONICAL_PARAMETERS_OUTSIDE_ENVELOPE");
            throw new IllegalStateException("E2E_MUTATION_ENVELOPE_REJECTED");
        }
        if (state.canonicalExecutions >= envelope.maximumMutations()) {
            state.reject("MUTATION_LIMIT_EXCEEDED");
            throw new IllegalStateException("E2E_MUTATION_ENVELOPE_REJECTED");
        }
        state.canonicalExecutions++;
    }

    public Decision status(UUID conversationId) {
        EnvelopeState state = envelopes.get(conversationId);
        if (state == null) return new Decision(true, "DISARMED", 0, null);
        return new Decision(state.violation == null, state.violation == null ? "ARMED" : state.violation,
                state.canonicalExecutions, state.semanticApproved ? "EXACT_ACTION_MATCH" : null);
    }

    public void disarm(UUID conversationId) { if (conversationId != null) envelopes.remove(conversationId); }

    private static boolean isMutationIntent(String category, String action) {
        return java.util.Set.of("DEVICE_ACTION_REQUEST", "SCHEDULE_ACTION_REQUEST", "SCENE_ACTION_REQUEST", "WORKFLOW_REQUEST")
                .contains(category) || java.util.Set.of("CREATE", "UPDATE", "MODIFY", "DELETE", "CANCEL", "TURN_ON", "TURN_OFF", "OPEN", "CLOSE", "SET_POSITION", "SET_BRIGHTNESS", "SET_TEMPERATURE", "SET_MODE", "SET_FAN_SPEED", "UNLOCK")
                .contains(action);
    }

    private static String normalize(String value) {
        return value == null ? "" : java.text.Normalizer.normalize(value, java.text.Normalizer.Form.NFD)
                .replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]", "");
    }
    private static String normalizeJson(String value) { return value == null ? "{}" : value.replaceAll("\\s+", ""); }
    private static String upper(String value) { return value == null ? "" : value.trim().toUpperCase(Locale.ROOT); }
    private static boolean blank(String value) { return value == null || value.isBlank(); }

    public record Envelope(Mode mode, UUID conversationId, Long propertyId, Long deviceId,
                           String deviceReference, String resourceType, String action, String capability,
                           String riskClass, String confirmationPolicy, int maximumMutations,
                           String parametersJson, Instant expiresAt) { }

    public record Decision(boolean allowed, String outcome, int canonicalExecutions, String semanticMatch) {
        private static Decision allow(String outcome) { return new Decision(true, outcome, 0, null); }
    }

    private static final class EnvelopeState {
        private final Envelope envelope;
        private volatile int canonicalExecutions;
        private volatile boolean semanticApproved;
        private volatile String violation;
        private EnvelopeState(Envelope envelope) { this.envelope = envelope; }
        private Decision reject(String outcome) {
            violation = outcome;
            return new Decision(false, outcome, canonicalExecutions, semanticApproved ? "EXACT_ACTION_MATCH" : null);
        }
    }
}
