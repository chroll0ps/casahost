package com.casahost.backend.ai;

import com.casahost.backend.ai.entity.AssistantMutationState;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.execution.service.DeviceSseEmitterService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Durable, bounded R15.7 workflow planner/executor. */
@Service
public class AssistantWorkflowService {
    private static final int MAX_TOTAL_STEPS = 8;
    private static final int MAX_MUTATING_STEPS = 5;
    private static final long TTL_MINUTES = 10;
    private static final java.util.Set<String> TERMINAL = java.util.Set.of("COMPLETED", "FAILED", "PARTIALLY_COMPLETED", "CANCELLED", "EXPIRED", "OWNER_REVIEW_REQUIRED");
    private final AssistantToolContextService contexts;
    private final AssistantDeviceActionService actions;
    private final AssistantRuntimeStateService runtime;
    private final DeviceSseEmitterService realtime;
    private final String executionInstanceId = UUID.randomUUID().toString();

    @Value("${casahost.e2e.enabled:false}")
    private boolean e2eEnabled;

    public AssistantWorkflowService(AssistantToolContextService contexts, AssistantDeviceActionService actions,
                                    AssistantRuntimeStateService runtime, DeviceSseEmitterService realtime) {
        this.contexts = contexts; this.actions = actions; this.runtime = runtime; this.realtime = realtime;
    }

    @Transactional
    public AssistantWorkflowDtos.PlanView propose(AssistantToolContextService.ContextRecord context, AssistantWorkflowDtos.ProposalInput input) {
        contexts.require(context.contextId());
        if (input == null || input.steps() == null || input.steps().isEmpty()) throw invalid("Workflow requires at least one step", "WORKFLOW_EMPTY");
        if (input.steps().size() > MAX_TOTAL_STEPS || input.steps().size() > MAX_MUTATING_STEPS) throw invalid("Workflow exceeds the bounded step limit", "WORKFLOW_STEP_LIMIT");
        UUID id = input.workflowId() == null ? UUID.randomUUID() : input.workflowId();
        Instant now = Instant.now();
        Instant expiresAt = input.expiresAt() == null ? now.plus(TTL_MINUTES, ChronoUnit.MINUTES) : input.expiresAt();
        if (!expiresAt.isAfter(now) || expiresAt.isAfter(now.plus(TTL_MINUTES, ChronoUnit.MINUTES))) throw invalid("Workflow expiry is invalid", "WORKFLOW_EXPIRY_INVALID");
        List<DurableStep> steps = new ArrayList<>();
        int order = 1;
        for (AssistantWorkflowDtos.StepInput stepInput : input.steps()) {
            UUID stepId = UUID.nameUUIDFromBytes((id + ":" + order).getBytes(java.nio.charset.StandardCharsets.UTF_8));
            UUID proposalId = UUID.nameUUIDFromBytes((id + ":proposal:" + order).getBytes(java.nio.charset.StandardCharsets.UTF_8));
            var proposal = actions.propose(context, new AssistantToolDtos.DeviceActionProposalInput(proposalId, input.conversationId(), stepInput.roomReference(), stepInput.deviceReference(), stepInput.capability(), stepInput.normalizedAction(), stepInput.normalizedValue(), expiresAt, "workflow-v1"));
            if (!"PROPOSED".equals(proposal.outcome()) || proposal.proposal() == null) throw invalid("Every workflow step must resolve and validate before confirmation", "WORKFLOW_STEP_INVALID");
            var view = proposal.proposal();
            steps.add(new DurableStep(stepId, proposalId, order++, view.roomReference(), view.deviceReference(), view.normalizedAction(), view.normalizedValue(), "PENDING", null));
        }
        DurablePlan plan = new DurablePlan(id, input.conversationId(), context.ownerId(), context.propertyId(), context.contextId(), expiresAt, input.planVersion() == null ? "1" : input.planVersion(), input.correlationId(), input.simulateFailure() && e2eEnabled, steps, "READY_FOR_CONFIRMATION", null, null, null, null);
        runtime.put("WORKFLOW", id, context.ownerId(), context.propertyId(), context.contextId(), input.conversationId(), "READY_FOR_CONFIRMATION", expiresAt, "workflow:" + id, plan);
        emit(context.propertyId(), "ASSISTANT_WORKFLOW_PROGRESS", Map.of("workflowId", id.toString(), "status", "READY_FOR_CONFIRMATION"));
        return view(plan);
    }

    public AssistantWorkflowDtos.PlanView get(AssistantToolContextService.ContextRecord context, UUID workflowId) {
        AssistantMutationState state = runtime.requireForUpdate(workflowId, context.ownerId(), context.propertyId(), context.contextId());
        DurablePlan plan = runtime.readPayload(state, DurablePlan.class);
        if (state.getExpiresAt().isBefore(Instant.now()) && !TERMINAL.contains(plan.status())) {
            plan = plan.withStatus("EXPIRED", plan.startedAt(), plan.completedAt()); runtime.replacePayload(state, plan); runtime.update(state, "EXPIRED", null);
            emit(plan.propertyId(), "ASSISTANT_PROPOSAL_EXPIRED", Map.of("workflowId", workflowId.toString()));
        }
        return view(plan);
    }

    @Transactional
    public AssistantWorkflowDtos.ResultView confirm(AssistantToolContextService.ContextRecord context, UUID workflowId) {
        contexts.require(context.contextId());
        AssistantMutationState state = runtime.requireForUpdate(workflowId, context.ownerId(), context.propertyId(), context.contextId());
        DurablePlan plan = runtime.readPayload(state, DurablePlan.class);
        AssistantWorkflowDtos.ResultView replay = runtime.readResult(state, AssistantWorkflowDtos.ResultView.class);
        if (replay != null) return replay;
        if (state.getExpiresAt().isBefore(Instant.now())) { var expired = result(plan, "EXPIRED", Instant.now()); runtime.update(state, "EXPIRED", expired); return expired; }
        if (plan.steps().stream().anyMatch(step -> "IN_PROGRESS".equals(step.status()))) {
            if (executionInstanceId.equals(plan.leaseId()) && plan.leaseExpiresAt() != null && plan.leaseExpiresAt().isAfter(Instant.now())) {
                return result(plan, "RUNNING", Instant.now());
            }
            plan = plan.withStatus("OWNER_REVIEW_REQUIRED", plan.startedAt(), Instant.now()); runtime.replacePayload(state, plan);
            var review = result(plan, "OWNER_REVIEW_REQUIRED", Instant.now()); runtime.update(state, "OWNER_REVIEW_REQUIRED", review); return review;
        }
        // Re-resolve and re-authorize every still-pending target before the
        // first canonical action. Execution below remains sequential and
        // fail-stop; this pass has no mutation side effects.
        for (DurableStep step : plan.steps()) {
            if ("SUCCESS".equals(step.status()) || "SKIPPED".equals(step.status())) continue;
            actions.revalidatePendingForPlan(context, step.proposalId());
        }
        Instant startedAt = plan.startedAt() == null ? Instant.now() : plan.startedAt();
        plan = plan.withStatus("RUNNING", startedAt, null).withLease(executionInstanceId, Instant.now().plusSeconds(30));
        int firstPending = -1;
        for (int i = 0; i < plan.steps().size(); i++) if (!"SUCCESS".equals(plan.steps().get(i).status()) && !"SKIPPED".equals(plan.steps().get(i).status())) { firstPending = i; break; }
        if (firstPending >= 0) plan = updateStep(plan, firstPending, "IN_PROGRESS", null);
        runtime.replacePayloadAndStatus(state, plan, "RUNNING");
        emit(plan.propertyId(), "ASSISTANT_WORKFLOW_PROGRESS", Map.of("workflowId", workflowId.toString(), "status", "RUNNING"));
        for (int index = 0; index < plan.steps().size(); index++) {
            DurableStep step = plan.steps().get(index);
            if ("SUCCESS".equals(step.status()) || "SKIPPED".equals(step.status())) continue;
            if (plan.simulateFailure() && index == 2) { plan = updateStep(plan, index, "FAILED", "TEST_ONLY simulated controller failure"); runtime.replacePayload(state, plan); emitStep(plan, plan.steps().get(index)); break; }
            if (!"IN_PROGRESS".equals(plan.steps().get(index).status())) {
                plan = updateStep(plan, index, "IN_PROGRESS", null); runtime.replacePayloadAndStatus(state, plan, "RUNNING");
            }
            try {
                var actionResult = actions.confirm(context, step.proposalId());
                boolean success = actionResult.resultStatus() != null && (actionResult.resultStatus().contains("SUCCESS") || actionResult.resultStatus().contains("CONFIRMED") || actionResult.resultStatus().contains("ACCEPTED"));
                plan = updateStep(plan, index, success ? "SUCCESS" : "FAILED", success ? "Authoritative device command accepted" : "Authoritative device command was not accepted");
            } catch (RuntimeException exception) {
                plan = updateStep(plan, index, "UNKNOWN_OUTCOME", "The physical outcome could not be verified");
            }
            runtime.replacePayloadAndStatus(state, plan, "RUNNING"); emitStep(plan, plan.steps().get(index));
            if ("FAILED".equals(plan.steps().get(index).status()) || "UNKNOWN_OUTCOME".equals(plan.steps().get(index).status())) {
                List<DurableStep> updated = new ArrayList<>(plan.steps());
                for (int remaining = index + 1; remaining < updated.size(); remaining++) updated.set(remaining, updated.get(remaining).withState("SKIPPED", "Stopped after an earlier failure"));
                plan = plan.withSteps(updated); runtime.replacePayload(state, plan); break;
            }
        }
        long completed = plan.steps().stream().filter(step -> "SUCCESS".equals(step.status())).count();
        long failed = plan.steps().stream().filter(step -> "FAILED".equals(step.status()) || "UNKNOWN_OUTCOME".equals(step.status())).count();
        long skipped = plan.steps().stream().filter(step -> "SKIPPED".equals(step.status())).count();
        boolean unknownOutcome = plan.steps().stream().anyMatch(step -> "UNKNOWN_OUTCOME".equals(step.status()));
        String status = unknownOutcome ? "OWNER_REVIEW_REQUIRED" : failed > 0 && completed > 0 ? "PARTIALLY_COMPLETED" : failed > 0 ? "FAILED" : "COMPLETED";
        plan = plan.withStatus(status, startedAt, Instant.now()).withLease(null, null);
        var finalResult = result(plan, status, plan.completedAt()); runtime.replacePayload(state, plan); runtime.update(state, status, finalResult);
        emit(plan.propertyId(), "ASSISTANT_WORKFLOW_COMPLETED", Map.of("workflowId", workflowId.toString(), "status", status, "completedCount", completed, "failedCount", failed, "skippedCount", skipped));
        return finalResult;
    }

    public Map<String, String> cancel(AssistantToolContextService.ContextRecord context, UUID workflowId) {
        AssistantMutationState state = runtime.requireForUpdate(workflowId, context.ownerId(), context.propertyId(), context.contextId());
        DurablePlan plan = runtime.readPayload(state, DurablePlan.class);
        if (state.getResultJson() != null || "RUNNING".equals(plan.status())) return Map.of("status", "NOT_CANCELLABLE");
        for (DurableStep step : plan.steps()) {
            if ("SUCCESS".equals(step.status()) || "SKIPPED".equals(step.status())) continue;
            Map<String, String> result = actions.cancel(context, step.proposalId());
            if (!"CANCELLED".equals(result.get("status"))) return Map.of("status", "NOT_CANCELLABLE");
        }
        runtime.update(state, "CANCELLED", null); emit(plan.propertyId(), "ASSISTANT_PROPOSAL_UPDATED", Map.of("workflowId", workflowId.toString(), "status", "CANCELLED")); return Map.of("status", "CANCELLED");
    }

    @Transactional(readOnly = true)
    public boolean isWorkflowConstituent(AssistantToolContextService.ContextRecord context, UUID proposalId) {
        if (context == null || proposalId == null) return false;
        var current = contexts.require(context.contextId());
        if (!java.util.Objects.equals(current.ownerId(), context.ownerId())
                || !java.util.Objects.equals(current.propertyId(), context.propertyId())) return false;
        return runtime.recentScopedPlans("WORKFLOW", context.ownerId(), context.propertyId(), context.contextId()).stream()
                .map(state -> runtime.readPayload(state, DurablePlan.class))
                .filter(java.util.Objects::nonNull)
                .flatMap(plan -> plan.steps().stream())
                .anyMatch(step -> proposalId.equals(step.proposalId()));
    }

    private DurablePlan updateStep(DurablePlan plan, int index, String status, String detail) { List<DurableStep> steps = new ArrayList<>(plan.steps()); steps.set(index, steps.get(index).withState(status, detail)); return plan.withSteps(steps); }
    private AssistantWorkflowDtos.PlanView view(DurablePlan plan) {
        return new AssistantWorkflowDtos.PlanView(plan.id(), plan.conversationId(), String.valueOf(plan.propertyId()),
                plan.status(), plan.planVersion(), true, plan.expiresAt(), plan.steps().stream()
                .map(step -> stepView(step)).toList());
    }
    private AssistantWorkflowDtos.ResultView result(DurablePlan plan, String status, Instant completedAt) {
        return new AssistantWorkflowDtos.ResultView(plan.id(), status, plan.steps().stream()
                .map(step -> stepView(step)).toList(),
                (int) plan.steps().stream().filter(step -> "SUCCESS".equals(step.status())).count(),
                (int) plan.steps().stream().filter(step -> "FAILED".equals(step.status()) || "UNKNOWN_OUTCOME".equals(step.status())).count(),
                (int) plan.steps().stream().filter(step -> "SKIPPED".equals(step.status())).count(),
                plan.startedAt(), completedAt, plan.correlationId());
    }
    private AssistantWorkflowDtos.StepView stepView(DurableStep step) {
        return new AssistantWorkflowDtos.StepView("step-" + step.order(), step.order(), step.roomName(),
                step.deviceName(), step.action(), step.value(), step.status(), step.detail());
    }
    private void emitStep(DurablePlan plan, DurableStep step) {
        emit(plan.propertyId(), "ASSISTANT_WORKFLOW_PROGRESS", Map.of("workflowId", plan.id().toString(),
                "stepId", "step-" + step.order(), "stepOrder", step.order(), "status", step.status(),
                "deviceName", step.deviceName()));
    }
    private void emit(Long propertyId, String eventName, Object payload) { realtime.emitAssistantEvent(propertyId, eventName, payload); }
    private CustomException invalid(String message, String code) { return new CustomException(message, HttpStatus.UNPROCESSABLE_ENTITY, code); }

    record DurablePlan(UUID id, UUID conversationId, Long ownerId, Long propertyId, UUID contextId, Instant expiresAt, String planVersion, String correlationId, boolean simulateFailure, List<DurableStep> steps, String status, Instant startedAt, Instant completedAt, String leaseId, Instant leaseExpiresAt) {
        DurablePlan withStatus(String value, Instant started, Instant completed) { return new DurablePlan(id, conversationId, ownerId, propertyId, contextId, expiresAt, planVersion, correlationId, simulateFailure, steps, value, started, completed, leaseId, leaseExpiresAt); }
        DurablePlan withSteps(List<DurableStep> values) { return new DurablePlan(id, conversationId, ownerId, propertyId, contextId, expiresAt, planVersion, correlationId, simulateFailure, values, status, startedAt, completedAt, leaseId, leaseExpiresAt); }
        DurablePlan withLease(String value, Instant expires) { return new DurablePlan(id, conversationId, ownerId, propertyId, contextId, expiresAt, planVersion, correlationId, simulateFailure, steps, status, startedAt, completedAt, value, expires); }
    }
    record DurableStep(UUID id, UUID proposalId, int order, String roomName, String deviceName, String action, Object value, String status, String detail) {
        DurableStep withState(String value, String explanation) { return new DurableStep(id, proposalId, order, roomName, deviceName, action, this.value, value, explanation); }
    }
}
