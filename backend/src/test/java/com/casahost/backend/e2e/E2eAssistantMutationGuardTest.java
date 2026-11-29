package com.casahost.backend.e2e;

import com.casahost.backend.ai.AssistantStructuredContext;
import com.casahost.backend.ml.gateway.MlContracts.AssistantContextReference;
import com.casahost.backend.ml.gateway.MlContracts.AssistantIntent;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class E2eAssistantMutationGuardTest {
    @Test
    void exactEnvelopeAllowsOnlyOneCanonicalTargetActionAfterSpringSemanticPreflight() {
        E2eAssistantMutationGuard guard = new E2eAssistantMutationGuard();
        UUID conversationId = UUID.randomUUID();
        guard.arm(exact(conversationId, 7L, 41L, "E2E Light A", "TURN_OFF"));
        AssistantIntent intent = new AssistantIntent("DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH",
                "E2E Bedroom A", "E2E Light A", null, "TURN_OFF", null, null, List.of(),
                false, null, "NO_CONFIRMATION_REQUIRED", false, null);

        var decision = guard.preflight(conversationId, 7L, intent, AssistantStructuredContext.empty(7L));
        assertTrue(decision.allowed());
        assertEquals("EXACT_ACTION_MATCH", decision.outcome());
        guard.authorizeCanonicalExecution(41L, 7L, "LIGHT", "TURN_OFF", "{}");
        assertEquals(1, guard.status(conversationId).canonicalExecutions());
        assertThrows(IllegalStateException.class, () -> guard.authorizeCanonicalExecution(41L, 7L, "LIGHT", "TURN_OFF", "{}"));
        assertEquals("MUTATION_LIMIT_EXCEEDED", guard.status(conversationId).outcome());
    }

    @Test
    void exactOrdinalDeviceActionCanReachPreflightWithoutConversationalRoomHint() {
        E2eAssistantMutationGuard guard = new E2eAssistantMutationGuard();
        UUID conversationId = UUID.randomUUID();
        guard.arm(exact(conversationId, 7L, 41L, "E2E Light A", "TURN_OFF"));
        AssistantStructuredContext context = AssistantStructuredContext.empty(7L)
                .withResultSet(List.of("E2E AC A", "E2E Curtain A", "E2E Light A"), 7L);
        AssistantIntent intent = new AssistantIntent("DEVICE_ACTION_REQUEST", "FRENCH", "FRENCH",
                null, null, null, "TURN_OFF", null, null, List.of(), false, null,
                "CONFIRMATION_REQUIRED", false, null,
                new AssistantContextReference("LAST_RESULT_ITEM", null, 3), null);

        var decision = guard.preflight(conversationId, 7L, intent, context);

        assertTrue(decision.allowed());
        assertEquals("EXACT_ACTION_MATCH", decision.outcome());
        assertEquals(0, guard.status(conversationId).canonicalExecutions());
    }

    @Test
    void outOfEnvelopeSemanticTargetCannotReachCanonicalExecution() {
        E2eAssistantMutationGuard guard = new E2eAssistantMutationGuard();
        UUID conversationId = UUID.randomUUID();
        guard.arm(exact(conversationId, 7L, 41L, "E2E Light A", "TURN_OFF"));
        AssistantIntent intent = new AssistantIntent("DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH",
                "E2E Bedroom A", "E2E Light B", null, "TURN_OFF", null, null, List.of(),
                false, null, "NO_CONFIRMATION_REQUIRED", false, null);

        assertFalse(guard.preflight(conversationId, 7L, intent, AssistantStructuredContext.empty(7L)).allowed());
        assertEquals("RESOURCE_OUTSIDE_ENVELOPE", guard.status(conversationId).outcome());
        assertThrows(IllegalStateException.class, () -> guard.authorizeCanonicalExecution(41L, 7L, "LIGHT", "TURN_OFF", "{}"));
        assertEquals(0, guard.status(conversationId).canonicalExecutions());
    }

    @Test
    void exactEnvelopeRejectsWrongCanonicalPropertyOrResourceType() {
        E2eAssistantMutationGuard guard = new E2eAssistantMutationGuard();
        UUID conversationId = UUID.randomUUID();
        guard.arm(exact(conversationId, 7L, 41L, "E2E Light A", "TURN_OFF"));
        AssistantIntent intent = new AssistantIntent("DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH",
                "E2E Bedroom A", "E2E Light A", null, "TURN_OFF", null, null, List.of(),
                false, null, "NO_CONFIRMATION_REQUIRED", false, null);
        assertTrue(guard.preflight(conversationId, 7L, intent, AssistantStructuredContext.empty(7L)).allowed());
        assertThrows(IllegalStateException.class, () ->
                guard.authorizeCanonicalExecution(41L, 8L, "LIGHT", "TURN_OFF", "{}"));
        assertEquals(0, guard.status(conversationId).canonicalExecutions());
    }

    @Test
    void deniedAndPlanOnlyPoliciesFailClosedForImmediateDeviceExecution() {
        E2eAssistantMutationGuard guard = new E2eAssistantMutationGuard();
        UUID deniedId = UUID.randomUUID();
        guard.arm(new E2eAssistantMutationGuard.Envelope(E2eAssistantMutationGuard.Mode.DENY_MUTATIONS,
                deniedId, 7L, null, null, null, null, null, null, null, 0, "{}", Instant.now().plusSeconds(60)));
        AssistantIntent action = new AssistantIntent("DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH",
                "Bedroom", "Light A", null, "TURN_OFF", null, null, List.of(), false, null,
                "NO_CONFIRMATION_REQUIRED", false, null);
        assertFalse(guard.preflight(deniedId, 7L, action, AssistantStructuredContext.empty(7L)).allowed());

        UUID planId = UUID.randomUUID();
        guard.disarm(deniedId);
        guard.arm(new E2eAssistantMutationGuard.Envelope(E2eAssistantMutationGuard.Mode.PLAN_ONLY,
                planId, 7L, null, null, null, null, null, null, null, 0, "{}", Instant.now().plusSeconds(60)));
        assertFalse(guard.preflight(planId, 7L, action, AssistantStructuredContext.empty(7L)).allowed());
        AssistantIntent schedule = new AssistantIntent("SCHEDULE_ACTION_REQUEST", "ENGLISH", "ENGLISH",
                null, null, null, "CREATE", null, "23:00", List.of(), false, null,
                "CONFIRMATION_REQUIRED", false, null);
        assertTrue(guard.preflight(planId, 7L, schedule, AssistantStructuredContext.empty(7L)).allowed());
    }

    private static E2eAssistantMutationGuard.Envelope exact(UUID conversationId, long propertyId,
                                                            long deviceId, String reference, String action) {
        return new E2eAssistantMutationGuard.Envelope(E2eAssistantMutationGuard.Mode.EXACT_DEVICE_ACTION,
                conversationId, propertyId, deviceId, reference, "LIGHT", action, action,
                "LOW", "NO_CONFIRMATION_REQUIRED", 1, "{}", Instant.now().plusSeconds(60));
    }
}
