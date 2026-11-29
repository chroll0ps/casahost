package com.casahost.backend.ai;

import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import static org.junit.jupiter.api.Assertions.*;

class AssistantMixedWorkflowContractTest {
    @Test
    void mixedPlanUsesTypedStepNamesAndPlanLevelConfirmation() {
        assertEquals("DEVICE_ACTION_STEP", AssistantMixedWorkflowDtos.DEVICE_ACTION_STEP);
        assertEquals("SCHEDULE_MUTATION_STEP", AssistantMixedWorkflowDtos.SCHEDULE_MUTATION_STEP);
        assertEquals(AssistantConfirmationPolicyV3.Decision.CONFIRMATION_REQUIRED,
                AssistantConfirmationPolicyV3.classifyWorkflow(true, true));
    }

    @Test
    void lowRiskDeviceOnlyPlanRemainsNonConfirmingAndBlockedUnlockStaysBlocked() {
        assertEquals(AssistantConfirmationPolicyV3.Decision.NO_CONFIRMATION_REQUIRED,
                AssistantConfirmationPolicyV3.classifyWorkflow(true, false));
        assertEquals(AssistantConfirmationPolicyV3.Decision.BLOCKED,
                AssistantConfirmationPolicyV3.classifyDevice("UNLOCK", false, false));
    }

    @Test
    void confirmationV3DistinguishesLowRiskDeviceActionsFromPersistentAndSensitivePlans() {
        for (String action : java.util.List.of("TURN_OFF", "SET_BRIGHTNESS", "SET_POSITION", "SET_TEMPERATURE")) {
            assertEquals(AssistantConfirmationPolicyV3.Decision.NO_CONFIRMATION_REQUIRED,
                    AssistantConfirmationPolicyV3.classifyDevice(action, false, false), action);
        }
        assertEquals(AssistantConfirmationPolicyV3.Decision.CONFIRMATION_REQUIRED,
                AssistantConfirmationPolicyV3.classifyDevice("GUEST_ACCESS", false, false));
        assertEquals(AssistantConfirmationPolicyV3.Decision.CONFIRMATION_REQUIRED,
                AssistantConfirmationPolicyV3.classifyWorkflow(false, true)); // schedule/automation/persistent plan
        assertEquals(AssistantConfirmationPolicyV3.Decision.CONFIRMATION_REQUIRED,
                AssistantConfirmationPolicyV3.classifyWorkflow(true, true)); // mixed low-risk + persistent
        assertEquals(AssistantConfirmationPolicyV3.Decision.BLOCKED,
                AssistantConfirmationPolicyV3.classifyDevice("UNLOCK", false, false));
    }

    @Test
    void structuredResultWindowIsBoundedAndPropertyScoped() {
        var context = AssistantStructuredContext.empty(42L).withResultSet(
                java.util.stream.IntStream.range(0, 30).mapToObj(index -> "device-" + index).toList(), 42L);
        assertEquals(20, context.lastResultSet().size());
        assertEquals("42", context.lastPropertyReference());
        assertTrue(context.providerHints().containsKey("last_result_set"));
        assertFalse(context.providerHints().containsKey("authorization"));
    }

    @Test
    void mixedProposalStoresTypedPlanWithoutExecutingBeforeConfirmation() {
        var actions = mock(AssistantDeviceActionService.class);
        var creations = mock(AssistantCreationService.class);
        var runtime = mock(AssistantRuntimeStateService.class);
        var contexts = mock(AssistantToolContextService.class);
        var realtime = mock(com.casahost.backend.execution.service.DeviceSseEmitterService.class);
        var context = new AssistantToolContextService.ContextRecord(UUID.randomUUID(), 7L, 42L,
                Instant.now().plusSeconds(300), "test");
        when(contexts.require(context.contextId())).thenReturn(context);
        when(runtime.scoped(any(), eq(7L), eq(42L), eq(context.contextId()))).thenReturn(Optional.empty());
        var deviceView = new AssistantToolDtos.DeviceActionProposalView(UUID.randomUUID(), UUID.randomUUID(),
                "Bedroom", "Main Light", "TURN_OFF", "TURN_OFF", null,
                "CONFIRMATION_REQUIRED", Instant.now().plusSeconds(120), AssistantConfirmationPolicyV3.VERSION);
        when(actions.propose(any(), any())).thenReturn(new AssistantToolDtos.DeviceActionProposalEnvelope("r15.5", "PROPOSED", deviceView, List.of(), null));
        when(creations.proposeSchedule(any(), any())).thenReturn(new AssistantCreationDtos.ProposalEnvelope("r15.6", "PROPOSED", Map.of(), List.of(), null));
        var service = new AssistantMixedWorkflowService(actions, creations, runtime, contexts, realtime);
        UUID conversationId = UUID.randomUUID();
        var temporal = new AssistantCreationDtos.TemporalInput("DAILY", LocalTime.of(23, 0), "Africa/Casablanca", LocalDate.now(), null, List.of(), "23:00");
        var plan = service.propose(context, new AssistantMixedWorkflowDtos.ProposalInput(UUID.randomUUID(), conversationId, List.of(
                new AssistantMixedWorkflowDtos.StepInput(AssistantMixedWorkflowDtos.DEVICE_ACTION_STEP, "Bedroom", "Main Light", "TURN_OFF", "TURN_OFF", null, null, 1),
                new AssistantMixedWorkflowDtos.StepInput(AssistantMixedWorkflowDtos.SCHEDULE_MUTATION_STEP, "Bedroom", "Main Light", "TURN_OFF", "TURN_OFF", null, temporal, 2)),
                Instant.now().plusSeconds(120), "v1", "test"));
        assertTrue(plan.confirmationRequired());
        assertEquals(2, plan.steps().size());
        assertEquals("step-1", plan.steps().get(0).stepId(),
                "child proposal IDs must not be exposed as Owner confirmation targets");
        verify(actions, never()).confirm(any(), any());
        verify(creations, never()).confirmSchedule(any(), any());
        verify(runtime).put(eq("MIXED"), any(), eq(7L), eq(42L), eq(context.contextId()), eq(conversationId), eq("PROPOSED"), any(), startsWith("mixed:"), any());
    }

    @Test
    void mixedConfirmationPrevalidatesEveryStepBeforeFirstCanonicalExecution() {
        var actions = mock(AssistantDeviceActionService.class);
        var creations = mock(AssistantCreationService.class);
        var runtime = mock(AssistantRuntimeStateService.class);
        var contexts = mock(AssistantToolContextService.class);
        var realtime = mock(com.casahost.backend.execution.service.DeviceSseEmitterService.class);
        UUID planId = UUID.randomUUID();
        UUID conversationId = UUID.randomUUID();
        var context = new AssistantToolContextService.ContextRecord(UUID.randomUUID(), 7L, 42L,
                Instant.now().plusSeconds(300), "test");
        when(contexts.require(context.contextId())).thenReturn(context);
        var state = new com.casahost.backend.ai.entity.AssistantMutationState(planId, "MIXED", 7L, 42L,
                context.contextId(), conversationId, "PROPOSED", Instant.now().plusSeconds(120),
                "mixed:" + planId, "{}", Instant.now(), Instant.now());
        var temporal = new AssistantCreationDtos.TemporalInput("DAILY", LocalTime.of(23, 0),
                "Africa/Casablanca", LocalDate.now(), null, List.of(), "23:00");
        var steps = List.of(
                new AssistantMixedWorkflowService.DurableStep(UUID.randomUUID(), 1,
                        AssistantMixedWorkflowDtos.DEVICE_ACTION_STEP, "Bedroom", "Main Light", "TURN_OFF",
                        null, null, Instant.now().plusSeconds(120)),
                new AssistantMixedWorkflowService.DurableStep(UUID.randomUUID(), 2,
                        AssistantMixedWorkflowDtos.SCHEDULE_MUTATION_STEP, "Bedroom", "Main Light", "TURN_OFF",
                        null, temporal, Instant.now().plusSeconds(120)));
        var service = new AssistantMixedWorkflowService(actions, creations, runtime, contexts, realtime);
        String version = "v1";
        var binding = service.binding(7L, 42L, context.contextId(), conversationId, planId, version,
                state.getExpiresAt(), steps);
        var plan = new AssistantMixedWorkflowService.DurablePlan(planId, conversationId, 7L, 42L,
                context.contextId(), state.getExpiresAt(), version, "test", "PROPOSED", steps, binding);
        when(runtime.requireForUpdate(planId, 7L, 42L, context.contextId())).thenReturn(state);
        when(runtime.readPayload(eq(state), eq(AssistantMixedWorkflowService.DurablePlan.class))).thenReturn(plan);
        when(runtime.readResult(eq(state), eq(AssistantMixedWorkflowDtos.ResultView.class))).thenReturn(null);
        doThrow(new com.casahost.backend.common.exception.CustomException(
                "Schedule target changed", org.springframework.http.HttpStatus.UNPROCESSABLE_ENTITY,
                "MIXED_SCHEDULE_STEP_NOT_PENDING"))
                .when(creations).revalidateScheduleForMixedPlan(context.contextId(), steps.get(1).proposalId());

        assertThrows(com.casahost.backend.common.exception.CustomException.class, () -> service.confirm(context, planId));
        verify(actions).revalidatePendingForPlan(context, steps.get(0).proposalId());
        verify(creations).revalidateScheduleForMixedPlan(context.contextId(), steps.get(1).proposalId());
        verify(actions, never()).confirm(any(), any());
        verify(creations, never()).confirmSchedule(any(), any());
    }

    @Test
    void acceptedDeviceCommandKeepsMixedWorkflowPendingAndSkipsLaterPersistentStep() {
        var actions = mock(AssistantDeviceActionService.class);
        var creations = mock(AssistantCreationService.class);
        var runtime = mock(AssistantRuntimeStateService.class);
        var contexts = mock(AssistantToolContextService.class);
        var realtime = mock(com.casahost.backend.execution.service.DeviceSseEmitterService.class);
        UUID planId = UUID.randomUUID();
        UUID conversationId = UUID.randomUUID();
        var context = new AssistantToolContextService.ContextRecord(UUID.randomUUID(), 7L, 42L,
                Instant.now().plusSeconds(300), "pending-device-command");
        when(contexts.require(context.contextId())).thenReturn(context);
        var state = new com.casahost.backend.ai.entity.AssistantMutationState(planId, "MIXED", 7L, 42L,
                context.contextId(), conversationId, "PROPOSED", Instant.now().plusSeconds(120),
                "mixed:" + planId, "{}", Instant.now(), Instant.now());
        var temporal = new AssistantCreationDtos.TemporalInput("DAILY", LocalTime.of(23, 0),
                "Africa/Casablanca", LocalDate.now(), null, List.of(), "23:00");
        var steps = List.of(
                new AssistantMixedWorkflowService.DurableStep(UUID.randomUUID(), 1,
                        AssistantMixedWorkflowDtos.DEVICE_ACTION_STEP, "Bedroom", "Main Light", "TURN_OFF",
                        null, null, Instant.now().plusSeconds(120)),
                new AssistantMixedWorkflowService.DurableStep(UUID.randomUUID(), 2,
                        AssistantMixedWorkflowDtos.SCHEDULE_MUTATION_STEP, "Bedroom", "Main Light", "TURN_OFF",
                        null, temporal, Instant.now().plusSeconds(120)));
        var service = new AssistantMixedWorkflowService(actions, creations, runtime, contexts, realtime);
        String version = "v1";
        var binding = service.binding(7L, 42L, context.contextId(), conversationId, planId, version,
                state.getExpiresAt(), steps);
        var plan = new AssistantMixedWorkflowService.DurablePlan(planId, conversationId, 7L, 42L,
                context.contextId(), state.getExpiresAt(), version, "test", "PROPOSED", steps, binding);
        when(runtime.requireForUpdate(planId, 7L, 42L, context.contextId())).thenReturn(state);
        when(runtime.readPayload(eq(state), eq(AssistantMixedWorkflowService.DurablePlan.class))).thenReturn(plan);
        when(runtime.readResult(eq(state), eq(AssistantMixedWorkflowDtos.ResultView.class))).thenReturn(null);
        when(actions.confirm(eq(context), eq(steps.get(0).proposalId()))).thenReturn(
                new AssistantToolDtos.DeviceActionResult(steps.get(0).proposalId(), "cmd-pending-1",
                        "COMMAND_PENDING", "Main Light", "TURN_OFF", null, "SENT", "COMMAND_PENDING",
                        Instant.now(), "test"));

        var result = service.confirm(context, planId);

        assertEquals("AWAITING_DEVICE_CONFIRMATION", result.status());
        assertEquals("PENDING", result.steps().get(0).status());
        assertEquals("SKIPPED", result.steps().get(1).status());
        assertEquals(0, result.completedCount());
        assertEquals(0, result.failedCount());
        assertEquals(1, result.skippedCount());
        verify(actions).confirm(eq(context), eq(steps.get(0).proposalId()));
        verify(creations, never()).confirmSchedule(any(), any());
        verify(runtime).update(eq(state), eq("AWAITING_DEVICE_CONFIRMATION"), any());
    }

    @Test
    void expiredMixedPlanReturnsInertResultWithoutConfirmingChildren() {
        var actions = mock(AssistantDeviceActionService.class);
        var creations = mock(AssistantCreationService.class);
        var runtime = mock(AssistantRuntimeStateService.class);
        var contexts = mock(AssistantToolContextService.class);
        var realtime = mock(com.casahost.backend.execution.service.DeviceSseEmitterService.class);
        UUID planId = UUID.randomUUID();
        UUID conversationId = UUID.randomUUID();
        var context = new AssistantToolContextService.ContextRecord(UUID.randomUUID(), 7L, 42L,
                Instant.now().plusSeconds(300), "test");
        when(contexts.require(context.contextId())).thenReturn(context);
        var state = new com.casahost.backend.ai.entity.AssistantMutationState(planId, "MIXED", 7L, 42L,
                context.contextId(), conversationId, "PROPOSED", Instant.now().minusSeconds(1),
                "mixed:" + planId, "{}", Instant.now(), Instant.now());
        var plan = new AssistantMixedWorkflowService.DurablePlan(planId, conversationId, 7L, 42L,
                context.contextId(), state.getExpiresAt(), "v1", "test", "PROPOSED", List.of(), null);
        when(runtime.requireForUpdate(planId, 7L, 42L, context.contextId())).thenReturn(state);
        when(runtime.readPayload(state, AssistantMixedWorkflowService.DurablePlan.class)).thenReturn(plan);

        var result = new AssistantMixedWorkflowService(actions, creations, runtime, contexts, realtime)
                .confirm(context, planId);

        assertEquals("EXPIRED", result.status());
        assertEquals(0, result.completedCount());
        verify(runtime).update(eq(state), eq("EXPIRED"), any());
        verifyNoInteractions(actions, creations);
    }

    @Test
    void materialModificationRotatesPlanIdentityAndCancelsOldBinding() {
        var actions = mock(AssistantDeviceActionService.class);
        var creations = mock(AssistantCreationService.class);
        var runtime = mock(AssistantRuntimeStateService.class);
        var contexts = mock(AssistantToolContextService.class);
        var realtime = mock(com.casahost.backend.execution.service.DeviceSseEmitterService.class);
        UUID oldPlanId = UUID.randomUUID();
        UUID conversationId = UUID.randomUUID();
        var context = new AssistantToolContextService.ContextRecord(UUID.randomUUID(), 7L, 42L,
                Instant.now().plusSeconds(300), "test");
        when(contexts.require(context.contextId())).thenReturn(context);
        var state = new com.casahost.backend.ai.entity.AssistantMutationState(oldPlanId, "MIXED", 7L, 42L,
                context.contextId(), conversationId, "PROPOSED", Instant.now().plusSeconds(120),
                "mixed:" + oldPlanId, "{}", Instant.now(), Instant.now());
        var temporal = new AssistantCreationDtos.TemporalInput("DAILY", LocalTime.of(23, 0),
                "Africa/Casablanca", LocalDate.now(), null, List.of(), "23:00");
        var oldSteps = List.of(
                new AssistantMixedWorkflowService.DurableStep(UUID.randomUUID(), 1,
                        AssistantMixedWorkflowDtos.DEVICE_ACTION_STEP, "Bedroom", "Main Light", "TURN_OFF",
                        null, null, Instant.now().plusSeconds(120)),
                new AssistantMixedWorkflowService.DurableStep(UUID.randomUUID(), 2,
                        AssistantMixedWorkflowDtos.SCHEDULE_MUTATION_STEP, "Bedroom", "Main Light", "TURN_OFF",
                        null, temporal, Instant.now().plusSeconds(120)));
        var oldPlan = new AssistantMixedWorkflowService.DurablePlan(oldPlanId, conversationId, 7L, 42L,
                context.contextId(), state.getExpiresAt(), "v1", "test", "PROPOSED", oldSteps, null);
        when(runtime.requireForUpdate(oldPlanId, 7L, 42L, context.contextId())).thenReturn(state);
        when(runtime.readPayload(eq(state), eq(AssistantMixedWorkflowService.DurablePlan.class))).thenReturn(oldPlan);
        when(actions.cancel(eq(context), any())).thenReturn(Map.of("status", "CANCELLED"));
        when(creations.cancelSchedule(eq(context.contextId()), any())).thenReturn(Map.of("status", "CANCELLED"));
        when(actions.propose(eq(context), any())).thenAnswer(invocation -> {
            var input = invocation.getArgument(1, AssistantToolDtos.DeviceActionProposalInput.class);
            var view = new AssistantToolDtos.DeviceActionProposalView(input.proposalId(), conversationId,
                    input.roomReference(), input.deviceReference(), input.capability(), input.normalizedAction(),
                    input.normalizedValue(), "CONFIRMATION_REQUIRED", input.expiresAt(), AssistantConfirmationPolicyV3.VERSION);
            return new AssistantToolDtos.DeviceActionProposalEnvelope("r15.5", "PROPOSED", view, List.of(), null);
        });
        when(creations.proposeSchedule(eq(context.contextId()), any())).thenReturn(
                new AssistantCreationDtos.ProposalEnvelope("r15.6", "PROPOSED", Map.of(), List.of(), null));

        var service = new AssistantMixedWorkflowService(actions, creations, runtime, contexts, realtime);
        var replacement = service.modify(context, oldPlanId, new AssistantMixedWorkflowDtos.ProposalInput(
                oldPlanId, conversationId, List.of(
                        new AssistantMixedWorkflowDtos.StepInput(AssistantMixedWorkflowDtos.DEVICE_ACTION_STEP,
                                "Bedroom", "Main Light", "TURN_OFF", "TURN_OFF", null, null, 1),
                        new AssistantMixedWorkflowDtos.StepInput(AssistantMixedWorkflowDtos.SCHEDULE_MUTATION_STEP,
                                "Bedroom", "Main Light", "TURN_OFF", "TURN_OFF", null, temporal, 2)),
                Instant.now().plusSeconds(120), "v2", "test"));

        assertNotEquals(oldPlanId, replacement.planId());
        assertEquals("v2", replacement.planVersion());
        verify(runtime).update(state, "CANCELLED", null);
        verify(runtime).put(eq("MIXED"), eq(replacement.planId()), eq(7L), eq(42L), eq(context.contextId()),
                eq(conversationId), eq("PROPOSED"), any(), eq("mixed:" + replacement.planId()), any());
        verify(runtime, never()).replacePayloadAndStatus(any(), any(), any());
    }
}
