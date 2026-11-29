package com.casahost.backend.ai;

import com.casahost.backend.common.security.AuthenticatedPrincipal;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

import java.util.UUID;
import java.util.Map;

/**
 * Private, versioned read-only tool boundary for the generative service.
 * Every operation derives property scope from the opaque context; callers
 * cannot submit a free-form property/device identifier for authorization.
 */
@RestController
public class AssistantToolController {
    private final AssistantToolContextService contexts;
    private final AssistantReadOnlyService reads;
    private final AssistantToolRegistry registry;
    private final AssistantToolMetrics metrics;
    private final AssistantToolAuditService audit;
    private final AssistantAuthorizationService authorization;
    private final AssistantDeviceActionService actions;
    private final AssistantCreationService creations;

    public AssistantToolController(AssistantToolContextService contexts,
                                    AssistantReadOnlyService reads,
                                   AssistantToolRegistry registry,
                                   AssistantToolMetrics metrics,
                                   AssistantToolAuditService audit,
                                   AssistantAuthorizationService authorization,
                                   AssistantDeviceActionService actions,
                                   AssistantCreationService creations) {
        this.contexts = contexts; this.reads = reads; this.registry = registry; this.metrics = metrics; this.audit = audit; this.authorization = authorization; this.actions = actions; this.creations = creations;
    }

    @PostMapping("/api/owner/properties/{propertyId}/assistant/context")
    @PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
    public ResponseEntity<AssistantToolDtos.ContextResponse> createContext(
            @PathVariable Long propertyId,
            @AuthenticationPrincipal AuthenticatedPrincipal principal,
            @RequestHeader(value = "X-Correlation-ID", required = false) String correlationId) {
        if (principal == null || principal.getUserId() == null) {
            return ResponseEntity.status(401).build();
        }
        return ResponseEntity.ok(contexts.mint(principal.getUserId(), propertyId, correlationId));
    }

    @GetMapping("/internal/ai/v1/tools")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<?> registry() { return ResponseEntity.ok(java.util.Map.of("apiVersion", AssistantToolRegistry.API_VERSION, "authorizationPolicy", AssistantToolRegistry.AUTHORIZATION_POLICY_VERSION, "tools", registry.names(), "metadata", registry.metadataView())); }

    @PostMapping("/internal/ai/v1/tools/property-summary")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<AssistantToolDtos.ToolEnvelope> propertySummary(@Valid @RequestBody ContextRequest request) {
        return invoke("get_property_summary", request.contextId(), () -> reads.propertySummary(contexts.require(request.contextId())));
    }

    @PostMapping("/internal/ai/v1/tools/rooms")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<AssistantToolDtos.ToolEnvelope> rooms(@Valid @RequestBody ContextRequest request) {
        return invoke("list_rooms", request.contextId(), () -> reads.listRooms(contexts.require(request.contextId())));
    }

    @PostMapping("/internal/ai/v1/tools/devices")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<AssistantToolDtos.ToolEnvelope> devices(@Valid @RequestBody DeviceRequest request) {
        return invoke("list_devices", request.contextId(), () -> reads.listDevices(contexts.require(request.contextId()), request.input()));
    }

    @PostMapping("/internal/ai/v1/tools/device-state")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<AssistantToolDtos.ToolEnvelope> deviceState(@Valid @RequestBody StateRequest request) {
        return invoke("get_device_state", request.contextId(), () -> reads.deviceState(contexts.require(request.contextId()), request.input()));
    }

    @PostMapping("/internal/ai/v1/tools/schedules")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<AssistantToolDtos.ToolEnvelope> schedules(@Valid @RequestBody ContextRequest request) {
        return invoke("list_schedules", request.contextId(), () -> reads.listSchedules(contexts.require(request.contextId())));
    }

    @PostMapping("/internal/ai/v1/tools/schedules/next")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<AssistantToolDtos.ToolEnvelope> nextSchedule(@Valid @RequestBody ContextRequest request) {
        return invoke("get_next_schedule", request.contextId(), () -> reads.nextSchedule(contexts.require(request.contextId())));
    }

    @PostMapping("/internal/ai/v1/tools/scenes")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<AssistantToolDtos.ToolEnvelope> scenes(@Valid @RequestBody ContextRequest request) {
        return invoke("list_scenes", request.contextId(), () -> reads.listScenes(contexts.require(request.contextId())));
    }

    @PostMapping("/internal/ai/v1/tools/scenes/detail")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<AssistantToolDtos.ToolEnvelope> sceneDetail(@Valid @RequestBody ResourceRequest request) {
        return invoke("get_scene_detail", request.contextId(), () -> reads.sceneDetail(contexts.require(request.contextId()), request.resourceId()));
    }

    @PostMapping("/internal/ai/v1/tools/automations")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<AssistantToolDtos.ToolEnvelope> automations(@Valid @RequestBody ContextRequest request) {
        return invoke("list_automations", request.contextId(), () -> reads.listAutomations(contexts.require(request.contextId())));
    }

    @PostMapping("/internal/ai/v1/tools/automations/detail")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<AssistantToolDtos.ToolEnvelope> automationDetail(@Valid @RequestBody ResourceRequest request) {
        return invoke("get_automation_detail", request.contextId(), () -> reads.automationDetail(contexts.require(request.contextId()), request.resourceId()));
    }

    @PostMapping("/internal/ai/v1/tools/recommendations")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<AssistantToolDtos.ToolEnvelope> recommendations(@Valid @RequestBody ContextRequest request) {
        return invoke("list_recommendations", request.contextId(), () -> reads.listRecommendations(contexts.require(request.contextId())));
    }

    @PostMapping("/internal/ai/v1/tools/recommendation-explanation")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<AssistantToolDtos.ToolEnvelope> recommendationExplanation(
            @Valid @RequestBody RecommendationExplanationRequest request) {
        return invoke("get_recommendation_explanation", request.contextId(),
                () -> reads.recommendationExplanation(contexts.require(request.contextId()), request.input()));
    }

    @PostMapping("/internal/ai/v1/actions/proposals")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<AssistantToolDtos.DeviceActionProposalEnvelope> actionProposal(
            @Valid @RequestBody AssistantToolDtos.DeviceActionProposalRequest request) {
        registry.require("execute_device_action");
        var context = contexts.require(request.contextId());
        authorization.requireTool(context, "execute_device_action");
        if (request.input() != null && request.input().normalizedAction() != null
                && "UNLOCK".equalsIgnoreCase(request.input().normalizedAction())) {
            authorization.requireDeviceAction(context, request.input().normalizedAction(), false);
        }
        return ResponseEntity.ok(actions.propose(context, request.input()));
    }

    @PostMapping("/internal/ai/v1/actions/confirm")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<AssistantToolDtos.DeviceActionResult> confirmAction(
            @Valid @RequestBody AssistantToolDtos.DeviceActionConfirmationRequest request) {
        registry.require("execute_device_action");
        var context = contexts.require(request.contextId());
        authorization.requireConfirmedMutation(context, "execute_device_action", request.confirmed());
        return ResponseEntity.ok(actions.confirm(context, request.proposalId()));
    }

    @PostMapping("/internal/ai/v1/actions/cancel")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<Map<String, String>> cancelAction(
            @Valid @RequestBody AssistantToolDtos.DeviceActionConfirmationRequest request) {
        registry.require("execute_device_action");
        var context = contexts.require(request.contextId());
        authorization.requireTool(context, "execute_device_action");
        authorization.recordCancellation();
        return ResponseEntity.ok(actions.cancel(context, request.proposalId()));
    }

    @PostMapping("/internal/ai/v1/creations/schedules/proposals")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<AssistantCreationDtos.ProposalEnvelope> scheduleProposal(
            @Valid @RequestBody AssistantCreationDtos.ScheduleProposalRequest request) {
        registry.require("create_schedule_from_proposal");
        var context = contexts.require(request.contextId());
        authorization.requireTool(context, "create_schedule_from_proposal");
        return ResponseEntity.ok(creations.proposeSchedule(context.contextId(), request.input()));
    }

    @PostMapping("/internal/ai/v1/creations/schedules/confirm")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<AssistantCreationDtos.ScheduleCreationResult> scheduleConfirm(
            @Valid @RequestBody AssistantCreationDtos.ConfirmationRequest request) {
        registry.require("create_schedule_from_proposal");
        authorization.requireConfirmedMutation(contexts.require(request.contextId()), "create_schedule_from_proposal", request.confirmed());
        return ResponseEntity.ok(creations.confirmSchedule(request.contextId(), request.proposalId()));
    }

    @PostMapping("/internal/ai/v1/creations/schedules/cancel")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<Map<String, String>> scheduleCancel(@Valid @RequestBody AssistantCreationDtos.ConfirmationRequest request) {
        registry.require("create_schedule_from_proposal");
        authorization.requireTool(contexts.require(request.contextId()), "create_schedule_from_proposal");
        authorization.recordCancellation();
        return ResponseEntity.ok(creations.cancelSchedule(request.contextId(), request.proposalId()));
    }

    @PostMapping("/internal/ai/v1/creations/scenes/proposals")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<AssistantCreationDtos.ProposalEnvelope> sceneProposal(
            @Valid @RequestBody AssistantCreationDtos.SceneProposalRequest request) {
        registry.require("create_scene_from_proposal");
        var context = contexts.require(request.contextId());
        authorization.requireTool(context, "create_scene_from_proposal");
        return ResponseEntity.ok(creations.proposeScene(context.contextId(), request.input()));
    }

    @PostMapping("/internal/ai/v1/creations/scenes/confirm")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<AssistantCreationDtos.SceneCreationResult> sceneConfirm(
            @Valid @RequestBody AssistantCreationDtos.ConfirmationRequest request) {
        registry.require("create_scene_from_proposal");
        authorization.requireConfirmedMutation(contexts.require(request.contextId()), "create_scene_from_proposal", request.confirmed());
        return ResponseEntity.ok(creations.confirmScene(request.contextId(), request.proposalId()));
    }

    @PostMapping("/internal/ai/v1/creations/scenes/cancel")
    @PreAuthorize("hasRole('AI_SERVICE')")
    public ResponseEntity<Map<String, String>> sceneCancel(@Valid @RequestBody AssistantCreationDtos.ConfirmationRequest request) {
        registry.require("create_scene_from_proposal");
        authorization.requireTool(contexts.require(request.contextId()), "create_scene_from_proposal");
        authorization.recordCancellation();
        return ResponseEntity.ok(creations.cancelScene(request.contextId(), request.proposalId()));
    }

    private ResponseEntity<AssistantToolDtos.ToolEnvelope> invoke(String tool, UUID contextId, java.util.function.Supplier<AssistantToolDtos.ToolEnvelope> operation) {
        registry.require(tool);
        authorization.requireTool(contexts.require(contextId), tool);
        var sample = metrics.start();
        try {
            AssistantToolDtos.ToolEnvelope result = operation.get();
            audit.record(tool, contextId, result.outcome());
            metrics.call(tool, result.outcome());
            if ("AMBIGUOUS".equals(result.outcome())) metrics.ambiguity(tool);
            if ("NOT_FOUND".equals(result.outcome())) metrics.notFound(tool);
            return ResponseEntity.ok(result);
        } catch (com.casahost.backend.common.exception.CustomException ex) {
            String outcome = ex.getError() == null ? "ERROR" : ex.getError();
            metrics.failure(tool, outcome);
            if ("ASSISTANT_CONTEXT_EXPIRED".equals(outcome)) metrics.expired();
            throw ex;
        } finally {
            metrics.finish(sample, tool, "completed");
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = false)
    public record ContextRequest(UUID contextId) { }
    @JsonIgnoreProperties(ignoreUnknown = false)
    public record ResourceRequest(UUID contextId, @jakarta.validation.constraints.NotNull @jakarta.validation.constraints.Positive Long resourceId) { }
    @JsonIgnoreProperties(ignoreUnknown = false)
    public record DeviceRequest(UUID contextId, AssistantToolDtos.ListDevicesInput input) { }
    @JsonIgnoreProperties(ignoreUnknown = false)
    public record StateRequest(UUID contextId, AssistantToolDtos.DeviceStateInput input) { }
    @JsonIgnoreProperties(ignoreUnknown = false)
    public record RecommendationExplanationRequest(UUID contextId, AssistantToolDtos.RecommendationExplanationInput input) { }
}
