package com.casahost.backend.ai;

import com.casahost.backend.ai.entity.AssistantMutationState;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.execution.service.DeviceSseEmitterService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalTime;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;

/**
 * Durable Spring facade for the constrained mixed-risk plan.  It deliberately
 * delegates each constituent to the frozen device and Schedule services; it
 * does not persist or execute a second copy of either domain model.
 */
@Service
public class AssistantMixedWorkflowService {
    private static final int MAX_TOTAL_STEPS = 8;
    private static final int MAX_MUTATING_STEPS = 5;
    private static final Set<String> DEVICE_ACTIONS = Set.of(
            "TURN_ON", "TURN_OFF", "OPEN", "CLOSE", "SET_BRIGHTNESS", "SET_POSITION",
            "SET_TEMPERATURE", "SET_MODE", "SET_FAN_SPEED");

    private final AssistantDeviceActionService actions;
    private final AssistantCreationService creations;
    private final AssistantRuntimeStateService runtime;
    private final AssistantToolContextService contexts;
    private final DeviceSseEmitterService realtime;

    public AssistantMixedWorkflowService(AssistantDeviceActionService actions,
                                         AssistantCreationService creations,
                                         AssistantRuntimeStateService runtime,
                                         AssistantToolContextService contexts,
                                         DeviceSseEmitterService realtime) {
        this.actions = actions;
        this.creations = creations;
        this.runtime = runtime;
        this.contexts = contexts;
        this.realtime = realtime;
    }

    @Transactional
    public AssistantMixedWorkflowDtos.PlanView propose(AssistantToolContextService.ContextRecord context,
                                                        AssistantMixedWorkflowDtos.ProposalInput input) {
        validatePlan(context, input);
        UUID planId = input.planId() == null ? UUID.randomUUID() : input.planId();
        Instant expiresAt = boundedExpiry(input.expiresAt());
        String planVersion = nonBlank(input.planVersion(), "mixed-plan-v1");
        List<DurableStep> durable = buildAndValidateConstituents(context, input, planId, expiresAt, planVersion);
        String correlationId = nonBlank(input.correlationId(), "owner-assistant-mixed");
        DurablePlan plan = new DurablePlan(planId, input.conversationId(), context.ownerId(), context.propertyId(),
                context.contextId(), expiresAt, planVersion, correlationId, "PROPOSED", durable,
                binding(context.ownerId(), context.propertyId(), context.contextId(), input.conversationId(),
                        planId, planVersion, expiresAt, durable));
        AssistantMutationState existing = runtime.scoped(planId, context.ownerId(), context.propertyId(), context.contextId()).orElse(null);
        if (existing != null) {
            DurablePlan stored = runtime.readPayload(existing, DurablePlan.class);
            if (!Objects.equals(stored.steps(), durable) || !Objects.equals(stored.conversationId(), input.conversationId())) {
                throw invalid("MIXED_PLAN_REUSE_MISMATCH", "A plan identifier cannot be reused for a different plan");
            }
            return view(stored);
        }
        runtime.put("MIXED", planId, context.ownerId(), context.propertyId(), context.contextId(), input.conversationId(),
                "PROPOSED", expiresAt, "mixed:" + planId, plan);
        emit(context.propertyId(), "ASSISTANT_WORKFLOW_PROGRESS", Map.of("workflowId", planId.toString(), "status", "READY_FOR_CONFIRMATION"));
        return view(plan);
    }

    /** Replace a pending plan after a material Owner modification. */
    @Transactional
    public AssistantMixedWorkflowDtos.PlanView modify(AssistantToolContextService.ContextRecord context,
                                                       UUID planId,
                                                       AssistantMixedWorkflowDtos.ProposalInput input) {
        if (planId == null || input == null || !Objects.equals(planId, input.planId())) {
            throw invalid("MIXED_PLAN_ID_REQUIRED", "The pending plan identifier is required");
        }
        AssistantMutationState state = runtime.requireForUpdate(planId, context.ownerId(), context.propertyId(), context.contextId());
        DurablePlan current = runtime.readPayload(state, DurablePlan.class);
        if (!"PROPOSED".equals(state.getStatus()) || state.getExpiresAt().isBefore(Instant.now())
                || state.getResultJson() != null) {
            throw invalid("MIXED_PLAN_NOT_MODIFIABLE", "The pending plan is no longer modifiable");
        }
        // Rotate the parent identity on every material edit. A confirmation
        // click or replay bound to the old proposal can never authorize the
        // replacement plan.
        UUID replacementId = UUID.randomUUID();
        AssistantMixedWorkflowDtos.ProposalInput versioned = new AssistantMixedWorkflowDtos.ProposalInput(
                replacementId, input.conversationId(), input.steps(), input.expiresAt(),
                nonBlank(input.planVersion(), current.planVersion() + ".modified"), input.correlationId());
        validatePlan(context, versioned);
        Instant expiresAt = boundedExpiry(versioned.expiresAt());
        List<DurableStep> durable = buildAndValidateConstituents(context, versioned, replacementId, expiresAt, versioned.planVersion());
        String correlationId = nonBlank(versioned.correlationId(), current.correlationId());
        DurablePlan replacement = new DurablePlan(replacementId, versioned.conversationId(), context.ownerId(), context.propertyId(),
                context.contextId(), expiresAt, versioned.planVersion(), correlationId, "PROPOSED", durable,
                binding(context.ownerId(), context.propertyId(), context.contextId(), versioned.conversationId(),
                        replacementId, versioned.planVersion(), expiresAt, durable));
        cancelConstituents(context, current.steps());
        runtime.update(state, "CANCELLED", null);
        runtime.put("MIXED", replacementId, context.ownerId(), context.propertyId(), context.contextId(),
                versioned.conversationId(), "PROPOSED", expiresAt, "mixed:" + replacementId, replacement);
        emit(context.propertyId(), "ASSISTANT_PROPOSAL_UPDATED", Map.of("proposalId", planId.toString(), "status", "CANCELLED"));
        emit(context.propertyId(), "ASSISTANT_PROPOSAL_UPDATED", Map.of("proposalId", replacementId.toString(), "status", "READY_FOR_CONFIRMATION", "planVersion", replacement.planVersion()));
        return view(replacement);
    }

    @Transactional
    public AssistantMixedWorkflowDtos.ResultView confirm(AssistantToolContextService.ContextRecord context, UUID planId) {
        requireCurrentContext(context);
        AssistantMutationState state = runtime.requireForUpdate(planId, context.ownerId(), context.propertyId(), context.contextId());
        AssistantMixedWorkflowDtos.ResultView replay = runtime.readResult(state, AssistantMixedWorkflowDtos.ResultView.class);
        if (replay != null) return replay;
        DurablePlan plan = runtime.readPayload(state, DurablePlan.class);
        Instant started = Instant.now();
        if (state.getExpiresAt().isBefore(started)) {
            var expired = result(plan, "EXPIRED", List.of(), started, Instant.now());
            runtime.update(state, "EXPIRED", expired);
            return expired;
        }
        requirePlanBinding(plan, context, planId, state.getConversationId());
        if (!"PROPOSED".equals(state.getStatus())) {
            return result(plan, state.getStatus(), List.of(), started, Instant.now());
        }

        // Whole-plan prevalidation is deliberately read-only. No immediate
        // device action may execute until every child and persistent schedule
        // has been re-resolved, re-authorized, and validated.
        revalidateAllConstituents(context, plan);

        List<AssistantMixedWorkflowDtos.StepView> views = new ArrayList<>();
        int completed = 0;
        int failed = 0;
        int skipped = 0;
        boolean awaitingDevice = false;
        boolean stop = false;
        for (DurableStep step : plan.steps().stream().sorted(Comparator.comparingInt(DurableStep::executionOrder)).toList()) {
            if (stop) {
                views.add(step.view("SKIPPED", "Not executed after an earlier failure"));
                skipped++;
                continue;
            }
            try {
                if (AssistantMixedWorkflowDtos.DEVICE_ACTION_STEP.equals(step.stepType())) {
                    var device = actions.confirm(context, step.proposalId());
                    String status = device.resultStatus();
                    boolean ok = "DEVICE_CONFIRMED".equals(status) || "SUCCESS".equals(status);
                    if ("COMMAND_PENDING".equals(status)) {
                        views.add(step.view("PENDING", status + ":" + device.executionId()));
                        awaitingDevice = true;
                        stop = true;
                    } else {
                        views.add(step.view(ok ? "SUCCEEDED" : "FAILED", status));
                        if (ok) completed++; else { failed++; stop = true; }
                    }
                } else {
                    var schedule = creations.confirmSchedule(context.contextId(), step.proposalId());
                    boolean ok = "CREATED".equals(schedule.status()) || "ALREADY_EXISTS".equals(schedule.status());
                    views.add(step.view(ok ? "SUCCEEDED" : "FAILED", schedule.status()));
                    if (ok) completed++; else { failed++; stop = true; }
                }
                emit(context.propertyId(), "ASSISTANT_WORKFLOW_PROGRESS", Map.of("workflowId", planId.toString(), "stepId", "step-" + step.executionOrder(), "stepOrder", step.executionOrder(), "status", views.get(views.size() - 1).status()));
            } catch (RuntimeException ex) {
                views.add(step.view("FAILED", safeFailure(ex)));
                failed++;
                stop = true;
                emit(context.propertyId(), "ASSISTANT_WORKFLOW_PROGRESS", Map.of("workflowId", planId.toString(), "stepId", "step-" + step.executionOrder(), "stepOrder", step.executionOrder(), "status", "FAILED"));
            }
        }
        String status = awaitingDevice ? "AWAITING_DEVICE_CONFIRMATION"
                : failed == 0 ? "COMPLETED" : (completed > 0 ? "PARTIALLY_COMPLETED" : "FAILED");
        var result = new AssistantMixedWorkflowDtos.ResultView(plan.planId(), status, views, completed, failed, skipped,
                started, Instant.now(), plan.correlationId());
        runtime.update(state, status, result);
        emit(context.propertyId(), "ASSISTANT_WORKFLOW_COMPLETED", Map.of("workflowId", planId.toString(), "status", status, "completedCount", completed, "failedCount", failed, "skippedCount", skipped));
        return result;
    }

    @Transactional
    public Map<String, String> cancel(AssistantToolContextService.ContextRecord context, UUID planId) {
        requireCurrentContext(context);
        AssistantMutationState state = runtime.requireForUpdate(planId, context.ownerId(), context.propertyId(), context.contextId());
        DurablePlan plan = runtime.readPayload(state, DurablePlan.class);
        if (state.getResultJson() != null) return Map.of("status", state.getStatus());
        if ("CANCELLED".equals(state.getStatus())) return Map.of("status", "CANCELLED");
        if (!"PROPOSED".equals(state.getStatus())) return Map.of("status", state.getStatus());
        cancelConstituents(context, plan.steps());
        runtime.update(state, "CANCELLED", null);
        emit(context.propertyId(), "ASSISTANT_PROPOSAL_UPDATED", Map.of("proposalId", planId.toString(), "status", "CANCELLED"));
        return Map.of("status", "CANCELLED");
    }

    /** True when an Owner-visible proposal ID is an internal child of any
     * retained mixed plan. Such children can only be confirmed via the parent. */
    @Transactional(readOnly = true)
    public boolean isMixedConstituent(AssistantToolContextService.ContextRecord context, UUID proposalId) {
        requireCurrentContext(context);
        if (proposalId == null) return false;
        return runtime.recentScopedPlans("MIXED", context.ownerId(), context.propertyId(), context.contextId()).stream()
                .map(state -> runtime.readPayload(state, DurablePlan.class))
                .filter(Objects::nonNull)
                .flatMap(plan -> plan.steps().stream())
                .anyMatch(step -> proposalId.equals(step.proposalId()));
    }

    private List<DurableStep> buildAndValidateConstituents(AssistantToolContextService.ContextRecord context,
                                                             AssistantMixedWorkflowDtos.ProposalInput input,
                                                             UUID planId, Instant expiresAt, String planVersion) {
        List<DurableStep> durable = new ArrayList<>();
        int order = 1;
        for (AssistantMixedWorkflowDtos.StepInput step : input.steps()) {
            if (step == null || !Set.of(AssistantMixedWorkflowDtos.DEVICE_ACTION_STEP, AssistantMixedWorkflowDtos.SCHEDULE_MUTATION_STEP).contains(step.stepType())) {
                throw invalid("MIXED_STEP_TYPE_UNSUPPORTED", "The mixed plan contains an unsupported step type");
            }
            String action = upper(step.normalizedAction());
            if (!DEVICE_ACTIONS.contains(action) || "UNLOCK".equals(action)) {
                throw invalid("MIXED_STEP_ACTION_UNSUPPORTED", "The mixed plan contains an unsupported action");
            }
            UUID stepId = UUID.nameUUIDFromBytes((planId + ":" + planVersion + ":" + order).getBytes(java.nio.charset.StandardCharsets.UTF_8));
            if (AssistantMixedWorkflowDtos.DEVICE_ACTION_STEP.equals(step.stepType())) {
                var proposal = actions.propose(context, new AssistantToolDtos.DeviceActionProposalInput(stepId,
                        input.conversationId(), step.roomReference(), step.deviceReference(), action, action,
                        step.normalizedValue(), expiresAt, input.correlationId()));
                if (!"PROPOSED".equals(proposal.outcome()) || proposal.proposal() == null) {
                    throw invalid("MIXED_DEVICE_STEP_INVALID", nonBlank(proposal.message(), "A device step could not be validated"));
                }
                durable.add(new DurableStep(stepId, order, step.stepType(), step.roomReference(), step.deviceReference(),
                        action, step.normalizedValue(), null, proposal.proposal().expiresAt()));
            } else {
                AssistantCreationDtos.TemporalInput temporal = step.temporal();
                if (temporal == null || temporal.localTime() == null || temporal.timezone() == null || temporal.timezone().isBlank()) {
                    throw invalid("MIXED_SCHEDULE_TEMPORAL_REQUIRED", "A schedule step requires local time and timezone");
                }
                actions.validateActionTarget(context, step.roomReference(), step.deviceReference(), action,
                        action, step.normalizedValue());
                var proposal = creations.proposeSchedule(context.contextId(), new AssistantCreationDtos.ScheduleProposalInput(
                        stepId, input.conversationId(), "Assistant mixed plan schedule", null, null, null,
                        step.roomReference(), step.deviceReference(), action, action, step.normalizedValue(), temporal, true,
                        expiresAt, 1, input.correlationId(), String.valueOf(context.propertyId()), "PENDING_CONFIRMATION", "PROPOSED"));
                if (!"PROPOSED".equals(proposal.outcome())) {
                    throw invalid("MIXED_SCHEDULE_STEP_INVALID", nonBlank(proposal.message(), "The schedule step could not be validated"));
                }
                durable.add(new DurableStep(stepId, order, step.stepType(), step.roomReference(), step.deviceReference(),
                        action, step.normalizedValue(), temporal, expiresAt));
            }
            order++;
        }
        return List.copyOf(durable);
    }

    private void validatePlan(AssistantToolContextService.ContextRecord context, AssistantMixedWorkflowDtos.ProposalInput input) {
        requireCurrentContext(context);
        if (input == null || input.conversationId() == null || input.steps() == null || input.steps().isEmpty()) throw invalid("MIXED_PLAN_EMPTY", "The mixed plan must contain steps");
        if (input.steps().size() > MAX_TOTAL_STEPS || input.steps().size() > MAX_MUTATING_STEPS) throw invalid("MIXED_PLAN_BOUNDS_EXCEEDED", "The mixed plan exceeds the bounded mutation limit");
        boolean hasDevice = input.steps().stream().anyMatch(step -> step != null && AssistantMixedWorkflowDtos.DEVICE_ACTION_STEP.equals(step.stepType()));
        boolean hasPersistent = input.steps().stream().anyMatch(step -> step != null && AssistantMixedWorkflowDtos.SCHEDULE_MUTATION_STEP.equals(step.stepType()));
        if (!hasDevice || !hasPersistent) throw invalid("MIXED_PLAN_REQUIRES_CROSS_DOMAIN_STEPS", "A combined plan must contain an immediate device step and a persistent schedule step");
        if (AssistantConfirmationPolicyV3.classifyWorkflow(true, hasPersistent)
                != AssistantConfirmationPolicyV3.Decision.CONFIRMATION_REQUIRED) {
            throw invalid("MIXED_PLAN_CONFIRMATION_POLICY_INVALID", "The combined plan requires plan-level confirmation");
        }
    }

    private void revalidateAllConstituents(AssistantToolContextService.ContextRecord context, DurablePlan plan) {
        boolean hasPersistent = plan.steps().stream().anyMatch(step -> AssistantMixedWorkflowDtos.SCHEDULE_MUTATION_STEP.equals(step.stepType()));
        boolean allDeviceStepsLowRisk = plan.steps().stream()
                .filter(step -> AssistantMixedWorkflowDtos.DEVICE_ACTION_STEP.equals(step.stepType()))
                .allMatch(step -> AssistantConfirmationPolicyV3.classifyDevice(step.action(), false, false)
                        == AssistantConfirmationPolicyV3.Decision.NO_CONFIRMATION_REQUIRED);
        if (AssistantConfirmationPolicyV3.classifyWorkflow(allDeviceStepsLowRisk, hasPersistent)
                != AssistantConfirmationPolicyV3.Decision.CONFIRMATION_REQUIRED) {
            throw invalid("MIXED_CONFIRMATION_POLICY_CHANGED", "The combined plan no longer meets its confirmation policy");
        }
        for (DurableStep step : plan.steps().stream().sorted(Comparator.comparingInt(DurableStep::executionOrder)).toList()) {
            if (AssistantMixedWorkflowDtos.DEVICE_ACTION_STEP.equals(step.stepType())) {
                actions.revalidatePendingForPlan(context, step.proposalId());
            } else if (AssistantMixedWorkflowDtos.SCHEDULE_MUTATION_STEP.equals(step.stepType())) {
                creations.revalidateScheduleForMixedPlan(context.contextId(), step.proposalId());
                actions.validateActionTarget(context, step.roomReference(), step.deviceReference(), step.action(),
                        step.action(), step.value());
            } else {
                throw invalid("MIXED_PLAN_STEP_TYPE_INVALID", "The pending plan contains an unsupported step");
            }
            if (AssistantConfirmationPolicyV3.classifyDevice(step.action(), false, false)
                    == AssistantConfirmationPolicyV3.Decision.BLOCKED) {
                throw invalid("MIXED_PLAN_STEP_BLOCKED", "A pending step is blocked by policy");
            }
        }
    }

    private void requireCurrentContext(AssistantToolContextService.ContextRecord context) {
        if (context == null || context.contextId() == null || context.ownerId() == null || context.propertyId() == null) {
            throw invalid("MIXED_CONTEXT_REQUIRED", "Assistant context is required");
        }
        AssistantToolContextService.ContextRecord current = contexts.require(context.contextId());
        if (!Objects.equals(current.ownerId(), context.ownerId()) || !Objects.equals(current.propertyId(), context.propertyId())) {
            throw invalid("MIXED_CONTEXT_SCOPE_MISMATCH", "Assistant context is outside the active owner and property scope");
        }
    }

    private void requirePlanBinding(DurablePlan plan, AssistantToolContextService.ContextRecord context,
                                    UUID planId, UUID conversationId) {
        if (!Objects.equals(plan.planId(), planId) || !Objects.equals(plan.ownerId(), context.ownerId())
                || !Objects.equals(plan.propertyId(), context.propertyId())
                || !Objects.equals(plan.contextId(), context.contextId())
                || !Objects.equals(plan.conversationId(), conversationId)
                || plan.confirmationBinding() == null
                || !plan.confirmationBinding().matches(context.ownerId(), context.propertyId(), context.contextId(),
                        plan.conversationId(), plan.planId(), resourceFingerprint(plan.steps()),
                        parameterFingerprint(plan.steps()), plan.planVersion(), Instant.now())) {
            throw invalid("MIXED_CONFIRMATION_BINDING_MISMATCH", "The pending confirmation is not bound to this plan and conversation");
        }
    }

    AssistantConfirmationBindingV2 binding(Long ownerId, Long propertyId, UUID contextId,
                                           UUID conversationId, UUID planId, String planVersion,
                                           Instant expiresAt, List<DurableStep> steps) {
        return new AssistantConfirmationBindingV2(ownerId, propertyId, contextId, conversationId, planId,
                resourceFingerprint(steps), parameterFingerprint(steps), planVersion, expiresAt);
    }

    private String resourceFingerprint(List<DurableStep> steps) {
        return digest(steps.stream().sorted(Comparator.comparingInt(DurableStep::executionOrder))
                .map(step -> step.executionOrder() + "|" + step.stepType() + "|" + step.roomReference() + "|" + step.deviceReference())
                .collect(java.util.stream.Collectors.joining("\n")));
    }

    private String parameterFingerprint(List<DurableStep> steps) {
        return digest(steps.stream().sorted(Comparator.comparingInt(DurableStep::executionOrder))
                .map(step -> step.executionOrder() + "|" + step.action() + "|" + canonicalValue(step.value()) + "|"
                        + canonicalTemporal(step.temporal()))
                .collect(java.util.stream.Collectors.joining("\n")));
    }

    private String canonicalTemporal(AssistantCreationDtos.TemporalInput temporal) {
        if (temporal == null) return "";
        String days = temporal.daysOfWeek() == null ? "" : temporal.daysOfWeek().stream()
                .filter(Objects::nonNull).map(String::trim).filter(value -> !value.isEmpty())
                .map(value -> value.toUpperCase(Locale.ROOT)).sorted().collect(java.util.stream.Collectors.joining(","));
        return String.join("|", Objects.toString(temporal.recurrenceType(), ""),
                Objects.toString(temporal.localTime(), ""), Objects.toString(temporal.timezone(), ""),
                Objects.toString(temporal.startDate(), ""), Objects.toString(temporal.endDate(), ""), days);
    }

    private String canonicalValue(Object value) {
        if (value instanceof Map<?, ?> map) {
            return map.entrySet().stream().sorted(Comparator.comparing(entry -> String.valueOf(entry.getKey())))
                    .map(entry -> String.valueOf(entry.getKey()) + "=" + canonicalValue(entry.getValue()))
                    .collect(java.util.stream.Collectors.joining(",", "{", "}"));
        }
        if (value instanceof Collection<?> collection) {
            return collection.stream().map(this::canonicalValue).collect(java.util.stream.Collectors.joining(",", "[", "]"));
        }
        return String.valueOf(value);
    }

    private String digest(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 is required by the JRE", ex);
        }
    }

    private void cancelConstituents(AssistantToolContextService.ContextRecord context, List<DurableStep> steps) {
        for (DurableStep step : steps) {
            Map<String, String> result = AssistantMixedWorkflowDtos.DEVICE_ACTION_STEP.equals(step.stepType())
                    ? actions.cancel(context, step.proposalId())
                    : creations.cancelSchedule(context.contextId(), step.proposalId());
            if (!"CANCELLED".equals(result.get("status"))) {
                throw invalid("MIXED_CHILD_NOT_CANCELLABLE", "A pending plan step is no longer safely cancellable");
            }
        }
    }

    private AssistantMixedWorkflowDtos.PlanView view(DurablePlan plan) {
        return new AssistantMixedWorkflowDtos.PlanView(plan.planId(), plan.conversationId(), String.valueOf(plan.propertyId()),
                "READY_FOR_CONFIRMATION", plan.planVersion(), true, plan.expiresAt(),
                plan.steps().stream().sorted(Comparator.comparingInt(DurableStep::executionOrder)).map(step -> step.view("PENDING", "Confirmation required for the complete plan")).toList());
    }

    private AssistantMixedWorkflowDtos.ResultView result(DurablePlan plan, String status, List<AssistantMixedWorkflowDtos.StepView> steps, Instant started, Instant completedAt) {
        return new AssistantMixedWorkflowDtos.ResultView(plan.planId(), status, steps, 0, 0, 0, started, completedAt, plan.correlationId());
    }

    private Instant boundedExpiry(Instant candidate) {
        Instant now = Instant.now();
        if (candidate == null) return now.plusSeconds(120);
        if (candidate.isBefore(now.plusSeconds(5)) || candidate.isAfter(now.plusSeconds(600))) throw invalid("MIXED_EXPIRY_INVALID", "Plan expiry is outside the safe bound");
        return candidate;
    }
    private String upper(String value) { return value == null ? "" : value.trim().toUpperCase(Locale.ROOT); }
    private String nonBlank(String value, String fallback) { return value == null || value.isBlank() ? fallback : value; }
    private String safeFailure(RuntimeException ex) { return ex.getClass().getSimpleName().replaceAll("[^A-Za-z0-9_]", "_"); }
    private void emit(Long propertyId, String eventName, Object payload) { realtime.emitAssistantEvent(propertyId, eventName, payload); }
    private CustomException invalid(String code, String message) { return new CustomException(message, HttpStatus.UNPROCESSABLE_ENTITY, code); }

    record DurablePlan(UUID planId, UUID conversationId, Long ownerId, Long propertyId, UUID contextId,
                       Instant expiresAt, String planVersion, String correlationId, String status,
                       List<DurableStep> steps, AssistantConfirmationBindingV2 confirmationBinding) {
        DurablePlan(UUID planId, UUID conversationId, Long ownerId, Long propertyId, UUID contextId,
                    Instant expiresAt, String planVersion, String correlationId, String status, List<DurableStep> steps) {
            this(planId, conversationId, ownerId, propertyId, contextId, expiresAt, planVersion, correlationId,
                    status, steps, null);
        }
    }

    record DurableStep(UUID proposalId, int executionOrder, String stepType, String roomReference,
                       String deviceReference, String action, Object value,
                       AssistantCreationDtos.TemporalInput temporal, Instant expiresAt) {
        AssistantMixedWorkflowDtos.StepView view(String status, String detail) {
            return new AssistantMixedWorkflowDtos.StepView("step-" + executionOrder, executionOrder, stepType,
                    roomReference, deviceReference, action, value,
                    temporal == null || temporal.localTime() == null ? null : temporal.localTime().toString(),
                    temporal == null ? null : temporal.timezone(), status, detail);
        }
    }
}
