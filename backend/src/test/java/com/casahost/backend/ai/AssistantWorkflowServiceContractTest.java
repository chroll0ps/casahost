package com.casahost.backend.ai;

import com.casahost.backend.ai.entity.AssistantMutationState;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.execution.service.DeviceSseEmitterService;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class AssistantWorkflowServiceContractTest {
    @Test
    void allKnownPendingTargetsAreRevalidatedBeforeTheFirstCanonicalMutation() {
        var contexts = mock(AssistantToolContextService.class);
        var actions = mock(AssistantDeviceActionService.class);
        var runtime = mock(AssistantRuntimeStateService.class);
        var realtime = mock(DeviceSseEmitterService.class);
        var context = context();
        UUID workflowId = UUID.randomUUID();
        UUID conversationId = UUID.randomUUID();
        UUID firstProposal = UUID.randomUUID();
        UUID secondProposal = UUID.randomUUID();
        Instant expires = Instant.now().plusSeconds(120);
        var state = state(workflowId, conversationId, context, expires);
        var plan = plan(workflowId, conversationId, context, expires, List.of(
                step(1, firstProposal, "Bedroom", "Main Light"),
                step(2, secondProposal, "Salon", "Other Light")));
        when(contexts.require(context.contextId())).thenReturn(context);
        when(runtime.requireForUpdate(workflowId, context.ownerId(), context.propertyId(), context.contextId())).thenReturn(state);
        when(runtime.readPayload(eq(state), eq(AssistantWorkflowService.DurablePlan.class))).thenReturn(plan);
        when(runtime.readResult(eq(state), eq(AssistantWorkflowDtos.ResultView.class))).thenReturn(null);
        doThrow(new CustomException("Target is no longer valid", org.springframework.http.HttpStatus.UNPROCESSABLE_ENTITY,
                "WORKFLOW_TARGET_INVALID")).when(actions).revalidatePendingForPlan(context, secondProposal);

        var service = new AssistantWorkflowService(contexts, actions, runtime, realtime);

        assertThrows(CustomException.class, () -> service.confirm(context, workflowId));

        verify(actions).revalidatePendingForPlan(context, firstProposal);
        verify(actions).revalidatePendingForPlan(context, secondProposal);
        verify(actions, never()).confirm(any(), any());
        verify(runtime, never()).replacePayloadAndStatus(any(), any(), any());
    }

    @Test
    void runtimeFailureStopsLaterStepsAndReturnsTruthfulPartialOutcome() {
        var contexts = mock(AssistantToolContextService.class);
        var actions = mock(AssistantDeviceActionService.class);
        var runtime = mock(AssistantRuntimeStateService.class);
        var realtime = mock(DeviceSseEmitterService.class);
        var context = context();
        UUID workflowId = UUID.randomUUID();
        UUID conversationId = UUID.randomUUID();
        UUID firstProposal = UUID.randomUUID();
        UUID failingProposal = UUID.randomUUID();
        UUID skippedProposal = UUID.randomUUID();
        Instant expires = Instant.now().plusSeconds(120);
        var state = state(workflowId, conversationId, context, expires);
        var plan = plan(workflowId, conversationId, context, expires, List.of(
                step(1, firstProposal, "Bedroom", "Main Light"),
                step(2, failingProposal, "Bedroom", "Night Light"),
                step(3, skippedProposal, "Bedroom", "Curtain")));
        when(contexts.require(context.contextId())).thenReturn(context);
        when(runtime.requireForUpdate(workflowId, context.ownerId(), context.propertyId(), context.contextId())).thenReturn(state);
        when(runtime.readPayload(eq(state), eq(AssistantWorkflowService.DurablePlan.class))).thenReturn(plan);
        when(runtime.readResult(eq(state), eq(AssistantWorkflowDtos.ResultView.class))).thenReturn(null);
        when(actions.confirm(context, firstProposal)).thenReturn(new AssistantToolDtos.DeviceActionResult(
                firstProposal, "logical-1", "SUCCESS", "Main Light", "TURN_OFF", null,
                "SUCCESS", "ACCEPTED", Instant.now(), "test"));
        when(actions.confirm(context, failingProposal)).thenThrow(new IllegalStateException("controlled failure"));

        var service = new AssistantWorkflowService(contexts, actions, runtime, realtime);
        AssistantWorkflowDtos.ResultView result = service.confirm(context, workflowId);

        assertEquals("OWNER_REVIEW_REQUIRED", result.status());
        assertEquals(1, result.completedCount());
        assertEquals(1, result.failedCount());
        assertEquals(1, result.skippedCount());
        assertEquals(List.of("SUCCESS", "UNKNOWN_OUTCOME", "SKIPPED"),
                result.steps().stream().map(AssistantWorkflowDtos.StepView::status).toList());
        assertEquals("step-1", result.steps().get(0).stepId());
        assertEquals("step-2", result.steps().get(1).stepId());
        verify(actions).confirm(context, firstProposal);
        verify(actions).confirm(context, failingProposal);
        verify(actions, never()).confirm(context, skippedProposal);
        verify(runtime).update(eq(state), eq("OWNER_REVIEW_REQUIRED"), any());
    }

    @Test
    void confirmationReplayReturnsStoredResultWithoutExecutingAgain() {
        var contexts = mock(AssistantToolContextService.class);
        var actions = mock(AssistantDeviceActionService.class);
        var runtime = mock(AssistantRuntimeStateService.class);
        var realtime = mock(DeviceSseEmitterService.class);
        var context = context();
        UUID workflowId = UUID.randomUUID();
        UUID conversationId = UUID.randomUUID();
        Instant expires = Instant.now().plusSeconds(120);
        var state = state(workflowId, conversationId, context, expires);
        var plan = plan(workflowId, conversationId, context, expires,
                List.of(step(1, UUID.randomUUID(), "Bedroom", "Main Light")));
        var replay = new AssistantWorkflowDtos.ResultView(workflowId, "COMPLETED", List.of(), 1, 0, 0,
                Instant.now().minusSeconds(1), Instant.now(), "test");
        when(contexts.require(context.contextId())).thenReturn(context);
        when(runtime.requireForUpdate(workflowId, context.ownerId(), context.propertyId(), context.contextId())).thenReturn(state);
        when(runtime.readPayload(eq(state), eq(AssistantWorkflowService.DurablePlan.class))).thenReturn(plan);
        when(runtime.readResult(eq(state), eq(AssistantWorkflowDtos.ResultView.class))).thenReturn(replay);

        var result = new AssistantWorkflowService(contexts, actions, runtime, realtime).confirm(context, workflowId);

        assertSame(replay, result);
        verify(actions, never()).revalidatePendingForPlan(any(), any());
        verify(actions, never()).confirm(any(), any());
    }

    private AssistantToolContextService.ContextRecord context() {
        return new AssistantToolContextService.ContextRecord(UUID.randomUUID(), 7L, 42L,
                Instant.now().plusSeconds(300), "workflow-contract-test");
    }

    private AssistantMutationState state(UUID id, UUID conversationId,
                                          AssistantToolContextService.ContextRecord context, Instant expires) {
        return new AssistantMutationState(id, "WORKFLOW", context.ownerId(), context.propertyId(),
                context.contextId(), conversationId, "READY_FOR_CONFIRMATION", expires,
                "workflow:" + id, "{}", Instant.now(), Instant.now());
    }

    private AssistantWorkflowService.DurablePlan plan(UUID id, UUID conversationId,
                                                       AssistantToolContextService.ContextRecord context,
                                                       Instant expires,
                                                       List<AssistantWorkflowService.DurableStep> steps) {
        return new AssistantWorkflowService.DurablePlan(id, conversationId, context.ownerId(), context.propertyId(),
                context.contextId(), expires, "v1", "workflow-contract-test", false, steps,
                "READY_FOR_CONFIRMATION", null, null, null, null);
    }

    private AssistantWorkflowService.DurableStep step(int order, UUID proposalId, String room, String device) {
        return new AssistantWorkflowService.DurableStep(UUID.randomUUID(), proposalId, order, room, device,
                "TURN_OFF", null, "PENDING", null);
    }
}
