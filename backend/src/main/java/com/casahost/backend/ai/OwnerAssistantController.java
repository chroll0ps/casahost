package com.casahost.backend.ai;

import com.casahost.backend.common.security.AuthenticatedPrincipal;
import com.casahost.backend.common.security.AuthRateLimiter;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.execution.service.DeviceSseEmitterService;
import com.casahost.backend.ai.entity.AssistantMutationState;
import com.casahost.backend.ai.entity.AssistantConversationState;
import com.casahost.backend.ai.repository.AssistantConversationStateRepository;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.ml.gateway.MlContracts.AssistantIntent;
import com.casahost.backend.e2e.E2eAssistantMutationGuard;
import org.springframework.beans.factory.annotation.Autowired;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.transaction.annotation.Transactional;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/** Spring-only product facade over the frozen R15 services. */
@RestController
@RequestMapping("/api/owner/properties/{propertyId}/assistant")
@PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
public class OwnerAssistantController {
    /**
     * Production kill switch for the optional Generative Assistant surface.
     * Core CASAHOST APIs remain available when this is disabled.
     */
    @Value("${casahost.ai.assistant.enabled:true}")
    private boolean assistantEnabled;

    /**
     * Provider failure detail is retained only for isolated E2E diagnostics.
     * Production Owner responses continue to expose the generic safe error.
     */
    @Value("${casahost.e2e.enabled:false}")
    private boolean e2eEnabled;

    @Value("${casahost.e2e.access-key:}")
    private String e2eAccessKey;

    private final AssistantToolContextService contexts;
    private final AssistantReadOnlyService reads;
    private final AssistantDeviceActionService actions;
    private final AssistantCreationService creations;
    private final AssistantWorkflowService workflows;
    private final AssistantMixedWorkflowService mixedWorkflows;
    private final OwnerPropertyAccessService propertyAccess;
    private final DeviceSseEmitterService realtime;
    private final AuthRateLimiter rateLimiter;
    private final AssistantRuntimeStateService runtime;
    private final AssistantConversationStateRepository conversationStates;
    private final AssistantRuntimeMetrics runtimeMetrics;
    private final AssistantSemanticPlanningGateway semanticPlanning;
    private final ObjectMapper mapper;
    private static final int MAX_CONVERSATION_CACHE = 2_000;
    private final Map<UUID, Conversation> conversations = new ConcurrentHashMap<>();
    private E2eAssistantMutationGuard e2eMutationGuard;
    private AssistantPersistentScheduleService persistentSchedules;
    private AssistantExistingSceneService existingScenes;
    private AssistantAutomationService automations;

    public OwnerAssistantController(AssistantToolContextService contexts, AssistantReadOnlyService reads,
                                    AssistantDeviceActionService actions, AssistantCreationService creations,
                                    AssistantWorkflowService workflows, AssistantMixedWorkflowService mixedWorkflows,
                                    OwnerPropertyAccessService propertyAccess,
                                    DeviceSseEmitterService realtime, AuthRateLimiter rateLimiter,
                                    AssistantRuntimeStateService runtime,
                                    AssistantConversationStateRepository conversationStates,
                                    AssistantRuntimeMetrics runtimeMetrics,
                                    AssistantSemanticPlanningGateway semanticPlanning,
                                    ObjectMapper mapper) {
        this.contexts = contexts; this.reads = reads; this.actions = actions; this.creations = creations;
        this.workflows = workflows; this.mixedWorkflows = mixedWorkflows; this.propertyAccess = propertyAccess; this.realtime = realtime; this.rateLimiter = rateLimiter; this.runtime = runtime; this.conversationStates = conversationStates; this.runtimeMetrics = runtimeMetrics; this.semanticPlanning = semanticPlanning; this.mapper = mapper;
    }

    @Autowired(required = false)
    void setE2eMutationGuard(E2eAssistantMutationGuard guard) { this.e2eMutationGuard = guard; }

    @Autowired
    void setPersistentScheduleService(AssistantPersistentScheduleService service) { this.persistentSchedules = service; }

    @Autowired
    void setExistingSceneService(AssistantExistingSceneService service) { this.existingScenes = service; }

    @Autowired
    void setAssistantAutomationService(AssistantAutomationService service) { this.automations = service; }

    @PostMapping("/conversations")
    public ResponseEntity<ConversationState> createConversation(@PathVariable Long propertyId,
                                                                 @AuthenticationPrincipal AuthenticatedPrincipal principal,
                                                                 @RequestHeader(value = "X-Correlation-ID", required = false) String correlationId) {
        if (!assistantEnabled) return ResponseEntity.status(503).build();
        if (principal == null || principal.getUserId() == null) return ResponseEntity.status(401).build();
        rateLimiter.check("assistant-conversation:" + principal.getUserId(), 30, java.time.Duration.ofMinutes(1));
        var context = contexts.mint(principal.getUserId(), propertyId, correlationId);
        UUID conversationId = UUID.randomUUID();
        Conversation conversation = new Conversation(conversationId, principal.getUserId(), propertyId, context.contextId(), Instant.now(), new ArrayList<>(), new ContextHolder(AssistantStructuredContext.empty(propertyId)));
        conversationStates.save(new AssistantConversationState(conversationId, principal.getUserId(), propertyId, context.contextId(), conversation.createdAt(), conversation.createdAt()));
        conversations.put(conversationId, conversation);
        trimConversationCache();
        return ResponseEntity.ok(state(conversation));
    }

    @GetMapping("/conversations/{conversationId}")
    public ResponseEntity<ConversationState> getConversation(@PathVariable Long propertyId, @PathVariable UUID conversationId,
                                                               @AuthenticationPrincipal AuthenticatedPrincipal principal) {
        if (!assistantEnabled) return ResponseEntity.status(503).build();
        if (principal == null || principal.getUserId() == null) return ResponseEntity.status(401).build();
        rateLimiter.check("assistant-state:" + principal.getUserId(), 120, java.time.Duration.ofMinutes(1));
        return ResponseEntity.ok(state(ownedConversation(propertyId, conversationId, principal)));
    }

    @PostMapping("/conversations/{conversationId}/turns")
    /**
     * Keep the turn transaction rollback-safe.  Proposal validation has its
     * own narrowly-scoped transaction policy, but this outer boundary also
     * contains direct low-risk execution and must roll back if a runtime
     * error is raised after a canonical mutation.
     */
    @Transactional
    public ResponseEntity<TurnResponse> turn(@PathVariable Long propertyId, @PathVariable UUID conversationId,
                                              @AuthenticationPrincipal AuthenticatedPrincipal principal,
                                              @Valid @RequestBody TurnRequest request,
                                              @RequestHeader(value = "X-Casahost-E2E-Key", required = false) String diagnosticKey) {
        if (!assistantEnabled) return ResponseEntity.status(503).build();
        Conversation conversation = ownedConversation(propertyId, conversationId, principal);
        var turnState = conversationStates.findByIdForUpdate(conversationId).orElseThrow(() -> conversationNotFound());
        if (request.expectedVersion() != null && turnState.getVersion() != null && !request.expectedVersion().equals(turnState.getVersion())) {
            runtimeMetrics.staleTurn();
            return ResponseEntity.status(org.springframework.http.HttpStatus.CONFLICT)
                    .body(new TurnResponse(state(conversation), new Presentation("SAFE_ERROR", UUID.randomUUID().toString(),
                            localized(AssistantLanguagePolicy.requestLanguage(request.text(), "UNKNOWN",
                                            conversation.structuredContext().snapshot().lastResponseLanguage()),
                                    "This conversation changed. Please review the latest state and try again."),
                            Map.of("reason", "STALE_CONVERSATION_VERSION"))));
        }
        turnState.touch(Instant.now());
        conversationStates.save(turnState);
        rateLimiter.check("assistant-turn:" + principal.getUserId(), 60, java.time.Duration.ofMinutes(1));
        var context = contexts.require(conversation.contextId());
        Presentation response;
        try { response = route(context, conversationId, request.text(), conversation); }
        catch (RuntimeException ignored) {
            // A failed nested proposal can mark this turn rollback-only. Do
            // not continue saving convenience context or let commit replace a
            // safe rejection with UnexpectedRollbackException/HTTP 500.
            org.springframework.transaction.interceptor.TransactionAspectSupport
                    .currentTransactionStatus().setRollbackOnly();
            Presentation safe = new Presentation("SAFE_ERROR", UUID.randomUUID().toString(),
                    localized(AssistantLanguagePolicy.requestLanguage(request.text(), "UNKNOWN",
                                    conversation.structuredContext().snapshot().lastResponseLanguage()),
                            "I could not prepare that safely. Please clarify the request."), Map.of());
            return ResponseEntity.ok(new TurnResponse(state(conversation), safe));
        }
        response = ownerVisiblePresentation(response, diagnosticKey);
        try {
            turnState.updateSemanticContext(mapper.writeValueAsString(conversation.structuredContext().snapshot()), Instant.now());
            conversationStates.save(turnState);
        } catch (Exception ignored) {
            // Losing a convenience hint is safe; Spring resource and auth
            // state remains authoritative and the next turn can clarify.
        }
        synchronized (conversation.presentations()) {
            conversation.presentations().add(response);
            while (conversation.presentations().size() > 30) conversation.presentations().remove(0);
        }
        realtime.emitAssistantEvent(propertyId, "ASSISTANT_TURN_COMPLETED", Map.of("conversationId", conversationId.toString(), "presentationType", response.type()));
        if (Set.of("DEVICE_ACTION_PROPOSAL", "SCHEDULE_PROPOSAL", "SCHEDULE_UPDATE_PROPOSAL", "SCENE_PROPOSAL", "SCENE_RUN_PROPOSAL", "AUTOMATION_PROPOSAL", "WORKFLOW_PREVIEW").contains(response.type())) {
            realtime.emitAssistantEvent(propertyId, "ASSISTANT_PROPOSAL_UPDATED", Map.of("conversationId", conversationId.toString(), "presentationType", response.type()));
        }
        return ResponseEntity.ok(new TurnResponse(state(conversation), response));
    }

    private Presentation ownerVisiblePresentation(Presentation response, String diagnosticKey) {
        if (response == null || response.metadata() == null || response.metadata().isEmpty()) return response;
        if (e2eEnabled && e2eAccessKey != null && !e2eAccessKey.isBlank() && diagnosticKey != null
                && MessageDigest.isEqual(e2eAccessKey.getBytes(StandardCharsets.UTF_8),
                        diagnosticKey.getBytes(StandardCharsets.UTF_8))) return response;
        Map<String, Object> metadata = new LinkedHashMap<>(response.metadata());
        for (String internal : Set.of("semanticBoundaryTrace", "providerStatus", "providerSafeErrorCode",
                "providerValidationDiagnostics", "providerAttemptDiagnostics", "e2eMutationGuard",
                "semanticContextResolution")) metadata.remove(internal);
        return new Presentation(response.type(), response.id(), response.message(), Map.copyOf(metadata));
    }

    @PostMapping("/proposals/{proposalId}/confirm")
    public ResponseEntity<MutationResponse> confirm(@PathVariable Long propertyId, @PathVariable UUID proposalId,
                                                     @AuthenticationPrincipal AuthenticatedPrincipal principal,
                                                     @RequestBody(required = false) ProposalRequest request) {
        if (!assistantEnabled) return ResponseEntity.status(503).build();
        if (principal == null || principal.getUserId() == null) return ResponseEntity.status(401).build();
        rateLimiter.check("assistant-confirm:" + principal.getUserId(), 20, java.time.Duration.ofMinutes(1));
        ProposalRef proposal = durableProposal(proposalId, principal.getUserId(), propertyId);
        if (proposal == null || !Objects.equals(proposal.propertyId(), propertyId) || !Objects.equals(proposal.ownerId(), principal == null ? null : principal.getUserId())) return ResponseEntity.notFound().build();
        if (request != null && request.conversationId() != null && !Objects.equals(request.conversationId(), proposal.conversationId())) return ResponseEntity.notFound().build();
        var context = contexts.require(proposal.contextId());
        Conversation conversation = ownedConversation(propertyId, proposal.conversationId(), principal);
        // A completed mixed plan may be replayed by its exact Owner-bound ID
        // for an idempotent result. A rotated or cancelled proposal has no
        // terminal result and remains stale/inert.
        boolean terminalMixedReplay = "MIXED".equals(proposal.kind())
                && runtime.scopedWithoutContext(proposalId, principal.getUserId(), propertyId)
                        .map(state -> state.getResultJson() != null).orElse(false);
        if ((isStaleMixedConfirmationTarget(conversation, proposal) && !terminalMixedReplay)
                || (!"MIXED".equals(proposal.kind()) && mixedWorkflows.isMixedConstituent(context, proposalId))
                || (!"WORKFLOW".equals(proposal.kind()) && workflows.isWorkflowConstituent(context, proposalId))) {
            return ResponseEntity.notFound().build();
        }
        String responseLanguage = conversation.structuredContext().snapshot().lastResponseLanguage();
        Presentation presentation;
        String status;
        switch (proposal.kind()) {
            case "DEVICE" -> {
                var result = actions.confirm(context, proposalId); status = result.resultStatus();
                presentation = new Presentation("DEVICE_ACTION_RESULT", UUID.randomUUID().toString(),
                        localized(responseLanguage, "Your device request was accepted."),
                        Map.of("deviceResult", Map.of("proposalId", proposalId.toString(), "status", result.resultStatus(), "deviceName", result.deviceReference())));
            }
            case "SCHEDULE" -> {
                var result = creations.confirmSchedule(context.contextId(), proposalId); status = result.status();
                presentation = new Presentation("CREATED".equals(result.status()) ? "SCHEDULE_CREATED" : "SAFE_ERROR", UUID.randomUUID().toString(), scheduleMessage(result, responseLanguage), scheduleMetadata(result));
            }
            case "SCHEDULE_UPDATE" -> {
                var result = persistentSchedules.confirm(context, proposalId); status = result.status();
                boolean updated = "UPDATED".equals(result.status());
                presentation = new Presentation(updated ? "SCHEDULE_UPDATED" : "SAFE_ERROR", UUID.randomUUID().toString(),
                        localized(responseLanguage, updated ? "The schedule update was processed." : "I could not complete that schedule."),
                        Map.of("scheduleUpdateResult", result));
            }
            case "SCENE" -> {
                var result = creations.confirmScene(context.contextId(), proposalId); status = result.status();
                presentation = new Presentation("CREATED".equals(result.status()) ? "SCENE_CREATED" : "SAFE_ERROR", UUID.randomUUID().toString(), sceneMessage(result, responseLanguage), sceneMetadata(result));
            }
            case "SCENE_RUN" -> {
                var result = existingScenes.confirm(context, proposalId); status = result.status();
                presentation = new Presentation("SUBMITTED".equals(status) ? "SCENE_RUN_RESULT" : "SAFE_ERROR", UUID.randomUUID().toString(),
                        sceneRunMessage(responseLanguage, "SUBMITTED".equals(status) ? "SUBMITTED" : "FAILED"),
                        Map.of("sceneRunResult", result));
            }
            case "AUTOMATION" -> {
                var result = automations.confirm(context, proposalId); status = result.status();
                presentation = new Presentation("COMPLETED".equals(status) ? "AUTOMATION_RESULT" : "SAFE_ERROR",
                        UUID.randomUUID().toString(), localized(responseLanguage,
                        "COMPLETED".equals(status) ? "The automation change was completed." : "I could not complete that automation change."),
                        Map.of("automationResult", result));
            }
            case "WORKFLOW" -> {
                var result = workflows.confirm(context, proposalId); status = result.status();
                presentation = new Presentation("WORKFLOW_RESULT", UUID.randomUUID().toString(), workflowMessage(result, responseLanguage), Map.of("workflow", workflowMetadata(result)));
            }
            case "MIXED" -> {
                var result = mixedWorkflows.confirm(context, proposalId); status = result.status();
                presentation = new Presentation("WORKFLOW_RESULT", UUID.randomUUID().toString(), mixedWorkflowMessage(result, responseLanguage), Map.of("workflow", mixedWorkflowMetadata(result)));
            }
            default -> { status = "BLOCKED"; presentation = new Presentation("SAFE_ERROR", UUID.randomUUID().toString(), localized(responseLanguage, "This operation is not enabled."), Map.of()); }
        }
        markProposalState(conversation, proposalId, terminalState(status));
        if (proposalId.toString().equals(conversation.structuredContext().snapshot().pendingProposalId())) {
            conversation.structuredContext().update(conversation.structuredContext().snapshot().clearPending());
        }
        persistStructuredContext(conversation);
        synchronized (conversation.presentations()) {
            conversation.presentations().add(presentation);
        }
        realtime.emitAssistantEvent(propertyId, "ASSISTANT_PROPOSAL_UPDATED", Map.of("proposalId", proposalId.toString(), "status", status));
        return ResponseEntity.ok(new MutationResponse(status, presentation, state(conversation)));
    }

    @PostMapping("/proposals/{proposalId}/cancel")
    public ResponseEntity<MutationResponse> cancel(@PathVariable Long propertyId, @PathVariable UUID proposalId,
                                                    @AuthenticationPrincipal AuthenticatedPrincipal principal,
                                                    @RequestBody(required = false) ProposalRequest request) {
        if (!assistantEnabled) return ResponseEntity.status(503).build();
        if (principal == null || principal.getUserId() == null) return ResponseEntity.status(401).build();
        rateLimiter.check("assistant-cancel:" + principal.getUserId(), 20, java.time.Duration.ofMinutes(1));
        ProposalRef proposal = durableProposal(proposalId, principal.getUserId(), propertyId);
        if (proposal == null || !Objects.equals(proposal.propertyId(), propertyId) || !Objects.equals(proposal.ownerId(), principal == null ? null : principal.getUserId())) return ResponseEntity.notFound().build();
        if (request != null && request.conversationId() != null && !Objects.equals(request.conversationId(), proposal.conversationId())) return ResponseEntity.notFound().build();
        var context = contexts.require(proposal.contextId());
        Conversation conversation = ownedConversation(propertyId, proposal.conversationId(), principal);
        if (isStaleMixedConfirmationTarget(conversation, proposal)
                || (!"MIXED".equals(proposal.kind()) && mixedWorkflows.isMixedConstituent(context, proposalId))
                || (!"WORKFLOW".equals(proposal.kind()) && workflows.isWorkflowConstituent(context, proposalId))) {
            return ResponseEntity.notFound().build();
        }
        String responseLanguage = conversation.structuredContext().snapshot().lastResponseLanguage();
        String status = switch (proposal.kind()) {
            case "DEVICE" -> actions.cancel(context, proposalId).getOrDefault("status", "CANCELLED");
            case "SCHEDULE" -> creations.cancelSchedule(context.contextId(), proposalId).getOrDefault("status", "CANCELLED");
            case "SCHEDULE_UPDATE" -> persistentSchedules.cancel(context, proposalId).status();
            case "SCENE" -> creations.cancelScene(context.contextId(), proposalId).getOrDefault("status", "CANCELLED");
            case "SCENE_RUN" -> existingScenes.cancel(context, proposalId).status();
            case "AUTOMATION" -> automations.cancel(context, proposalId).status();
            case "MIXED" -> mixedWorkflows.cancel(context, proposalId).getOrDefault("status", "CANCELLED");
            default -> workflows.cancel(context, proposalId).getOrDefault("status", "CANCELLED");
        };
        boolean cancelled = "CANCELLED".equals(status);
        Presentation presentation = cancellationPresentation(responseLanguage, status);
        if (cancelled) {
            markProposalState(conversation, proposalId, "CANCELLED");
            conversation.structuredContext().update(conversation.structuredContext().snapshot().clearPending());
            persistStructuredContext(conversation);
        }
        synchronized (conversation.presentations()) {
            conversation.presentations().add(presentation);
        }
        realtime.emitAssistantEvent(propertyId, "ASSISTANT_PROPOSAL_UPDATED", Map.of("proposalId", proposalId.toString(), "status", status));
        return ResponseEntity.ok(new MutationResponse(status, presentation, state(conversation)));
    }

    private Presentation route(AssistantToolContextService.ContextRecord context, UUID conversationId, String text, Conversation conversation) {
        String contextLanguage = conversation.structuredContext().snapshot().lastResponseLanguage();
        String requestLanguage = AssistantLanguagePolicy.requestLanguage(text, "UNKNOWN", contextLanguage);
        conversation.structuredContext().update(conversation.structuredContext().snapshot()
                .withResponseLanguage(requestLanguage));
        AssistantSemanticPlanningGateway.PlanResult semantic = semanticPlanning.plan(
                context, conversationId, text, requestLanguage,
                conversation.structuredContext().snapshot().providerHints(),
                structuredReferents(conversation));
        if (semantic.enabled()) {
            if (!semantic.available() || semantic.intent() == null) {
                Map<String, Object> metadata = new LinkedHashMap<>();
                metadata.put("reason", "SEMANTIC_PROVIDER_UNAVAILABLE");
                if (e2eEnabled && semantic.response() != null) {
                    if (semantic.response().status() != null) metadata.put("providerStatus", semantic.response().status());
                    if (semantic.response().safeErrorCode() != null) metadata.put("providerSafeErrorCode", semantic.response().safeErrorCode());
                    if (semantic.response().safeValidationDiagnostics() != null && !semantic.response().safeValidationDiagnostics().isEmpty()) {
                        metadata.put("providerValidationDiagnostics", semantic.response().safeValidationDiagnostics());
                    }
                    if (semantic.response().safeProviderDiagnostics() != null && !semantic.response().safeProviderDiagnostics().isEmpty()) {
                        metadata.put("providerAttemptDiagnostics", semantic.response().safeProviderDiagnostics());
                    }
                }
                return new Presentation("SAFE_ERROR", UUID.randomUUID().toString(),
                        localized(AssistantLanguagePolicy.requestLanguage(text, "UNKNOWN",
                                        conversation.structuredContext().snapshot().lastResponseLanguage()),
                                "The assistant is temporarily unavailable. Please try again later."),
                        Map.copyOf(metadata));
            }
            AssistantStructuredContext contextBeforeMerge = conversation.structuredContext().snapshot();
            AssistantIntent mergedPlanForTrace = e2eEnabled
                    ? contextBeforeMerge.resolveFollowUp(semantic.intent()) : null;
            if (e2eEnabled && e2eMutationGuard != null) {
                var guard = e2eMutationGuard.preflight(conversationId, context.propertyId(), semantic.intent(),
                        contextBeforeMerge);
                if (!guard.allowed()) {
                    // A setup action can seed typed semantic context without
                    // executing. This is E2E-only; Spring still never treats
                    // that hint as authorization or resource truth.
                    if ("MUTATION_FORBIDDEN".equals(guard.outcome())
                            && "DEVICE_ACTION_REQUEST".equals(semantic.intent().intent())) {
                        AssistantIntent bounded = conversation.structuredContext().snapshot().resolveFollowUp(semantic.intent());
                        conversation.structuredContext().update(conversation.structuredContext().snapshot()
                                .withIntent(bounded, context.propertyId()));
                    }
                    Map<String, Object> metadata = new LinkedHashMap<>();
                    metadata.put("reason", "E2E_MUTATION_ENVELOPE_REJECTED");
                    metadata.put("e2eMutationGuard", guard.outcome());
                    if (semantic.response() != null && semantic.response().contextResolution() != null) {
                        metadata.put("semanticContextResolution", semantic.response().contextResolution());
                    }
                    metadata.put("semanticBoundaryTrace", AssistantSemanticBoundaryTrace.build(
                            semantic.response(), mergedPlanForTrace, conversation.structuredContext().snapshot(),
                            false, conversationId.toString(), context.contextId().toString()));
                    return new Presentation("CLARIFICATION", UUID.randomUUID().toString(),
                            localized(AssistantLanguagePolicy.requestLanguage(text, semantic.intent().responseLanguage(),
                                            conversation.structuredContext().snapshot().lastResponseLanguage()),
                                    "Please clarify the room or device."), Map.copyOf(metadata));
                }
            }
            Presentation routed = routeSemantic(context, conversationId, text, semantic.intent(), conversation);
            if (e2eEnabled || (semantic.response() != null && semantic.response().contextResolution() != null)) {
                Map<String, Object> metadata = new LinkedHashMap<>(routed.metadata());
                if (semantic.response() != null && semantic.response().contextResolution() != null) {
                    metadata.put("semanticContextResolution", semantic.response().contextResolution());
                }
                if (e2eEnabled) {
                    metadata.put("semanticBoundaryTrace", AssistantSemanticBoundaryTrace.build(
                            semantic.response(), mergedPlanForTrace, conversation.structuredContext().snapshot(),
                            true, conversationId.toString(), context.contextId().toString()));
                }
                return new Presentation(routed.type(), routed.id(), routed.message(), Map.copyOf(metadata));
            }
            return routed;
        }
        String normalized = text == null ? "" : text.trim().toLowerCase(Locale.ROOT);
        if (normalized.isBlank()) return text(localized("ENGLISH", "Tell me what you would like to check in your property."));
        if (isWorkflowRequest(normalized)) return workflowPresentation(context, conversationId, normalized);
        if (isScheduleCreation(normalized)) return schedulePresentation(context, conversationId, normalized);
        if (isSceneCreation(normalized)) return scenePresentation(context, conversationId, normalized);
        if (containsAny(normalized, "schedule", "schedules", "planning", "horaire", "برنامج")) {
            var result = reads.listSchedules(context); return text("Here are the schedules currently visible in this property.", Map.of("tool", "list_schedules", "data", result.data()));
        }
        if (containsAny(normalized, "scene", "scenes", "bedtime", "scène")) {
            var result = reads.listScenes(context); return text("Here are the scenes currently available in this property.", Map.of("tool", "list_scenes", "data", result.data()));
        }
        if (containsAny(normalized, "suggest", "recommend", "recommendation", "اقتراح")) {
            var result = reads.listRecommendations(context); return new Presentation("RECOMMENDATION", UUID.randomUUID().toString(), "These are the suggestions currently visible for this property.", Map.of("tool", "list_recommendations", "data", result.data()));
        }
        if (isDeviceStateQuery(normalized)) {
            String room = containsAny(normalized, "bedroom", "chambre", "bit n3as", "bit n3ass", "bit neass", "bit ne3as", "بيت النعاس") ? "bedroom" : containsAny(normalized, "salon", "living", "صالون") ? "salon" : null;
            String device = containsAny(normalized, "clim", "climatiseur", "ac", "كليم") ? "clim" : containsAny(normalized, "rideau", "curtain", "ريدو") ? "rideau" : "daw";
            var result = reads.deviceState(context, new AssistantToolDtos.DeviceStateInput(room, device));
            return text("Here is the latest verified device state.", Map.of("tool", "get_device_state", "outcome", result.outcome(), "data", result.data() == null ? Map.of() : result.data(), "candidates", result.candidates() == null ? List.of() : result.candidates(), "message", result.message() == null ? "" : result.message()));
        }
        if (containsAny(normalized, "summary", "résumé", "resume", "ملخص", "property")) {
            var result = reads.propertySummary(context); return text("Here is a current summary of your property.", Map.of("tool", "get_property_summary", "data", result.data()));
        }
        if (containsAny(normalized, "turn off", "tfi", "طفي", "allume", "turn on", "شعل", "close", "sed", "سد")) return devicePresentation(context, conversationId, normalized);
        if (containsAny(normalized, "device", "devices", "room", "salon", "bedroom", "chambre", "bit n3as", "bit n3ass", "bit neass", "bit ne3as", "daw", "do ", "dou ", "light", "lumiere", "clim", "rideau")) {
            var result = reads.listDevices(context, new AssistantToolDtos.ListDevicesInput(null, null, null, 50)); return text("Here are the devices currently visible in this property.", Map.of("tool", "list_devices", "data", result.data()));
        }
        return unrecognizedRequest(text);
    }

    private List<String> structuredReferents(Conversation conversation) {
        if (conversation == null) return List.of();
        List<String> values = new ArrayList<>();
        synchronized (conversation.presentations()) {
            conversation.presentations().stream().skip(Math.max(0, conversation.presentations().size() - 5)).forEach(item -> {
                Object device = item.metadata().get("deviceResult");
                if (device instanceof Map<?, ?> map && map.get("deviceName") != null) values.add("device:" + map.get("deviceName"));
                Object proposal = item.metadata().get("deviceProposal");
                if (proposal instanceof Map<?, ?> map && map.get("deviceName") != null) values.add("device:" + map.get("deviceName"));
                Object workflow = item.metadata().get("workflow");
                if (workflow instanceof Map<?, ?> map && map.get("workflowId") != null) values.add("workflow:" + map.get("workflowId"));
            });
        }
        return values.stream().filter(value -> value.length() <= 160).distinct().limit(20).toList();
    }

    /**
     * Provider-neutral path.  The model contributes only a typed
     * interpretation; Spring still resolves resources, applies policy, and
     * executes through the canonical domain services below.
     */
    private Presentation routeSemantic(AssistantToolContextService.ContextRecord context, UUID conversationId,
                                       String sourceText, AssistantIntent intent, Conversation conversation) {
        if (intent == null) return unrecognizedSemanticIntent("UNKNOWN");
        // Resolve only the bounded typed follow-up hints before routing. The
        // resulting target still passes the normal Spring resource, property,
        // authorization, capability, and risk gates below.
        intent = conversation.structuredContext().snapshot().resolveFollowUp(intent);
        // Provider language metadata is advisory.  Preserve the Owner's
        // request style when a provider returns UNKNOWN/ENGLISH for Arabic or
        // Darija, while keeping all authorization and execution decisions in
        // the existing Spring path.
        intent = intent.withResponseLanguage(
                AssistantLanguagePolicy.requestLanguage(sourceText, intent.responseLanguage(),
                        conversation.structuredContext().snapshot().lastResponseLanguage()));
        conversation.structuredContext().update(
                conversation.structuredContext().snapshot().withIntent(intent, context.propertyId()));
        if ("CANCEL".equalsIgnoreCase(intent.requestedAction()) || "CANCELLATION".equalsIgnoreCase(intent.intent())) {
            return cancelPendingSemantic(context, conversation, intent.responseLanguage());
        }
        if (intent.needsClarification() || "CLARIFICATION".equals(intent.intent())) {
            String question = AssistantLanguagePolicy.ownerText(intent.clarificationQuestion(), intent.responseLanguage(), localized(intent.responseLanguage(), "Please clarify the room or device."));
            String reason = "CONTEXT_EXPIRED".equals(intent.safetyReason()) ? "CONTEXT_EXPIRED" : "REFERENCE_REQUIRES_CLARIFICATION";
            return semanticClarification(question, conversation, reason, List.of());
        }
        String category = intent.intent() == null ? "UNKNOWN" : intent.intent();
        return switch (category) {
            case "PROPERTY_QUERY" -> semanticRead(context, intent, "property", reads.propertySummary(context), conversation);
            case "ROOM_QUERY" -> semanticRead(context, intent, "rooms", reads.listRooms(context), conversation);
            case "DEVICE_QUERY" -> semanticDeviceRead(context, intent, conversation);
            case "SCHEDULE_QUERY" -> "NEXT".equalsIgnoreCase(intent.requestedAction())
                    ? semanticRead(context, intent, "next schedule", reads.nextSchedule(context), conversation)
                    : semanticRead(context, intent, "schedules", reads.listSchedules(context), conversation);
            case "SCENE_QUERY" -> "DETAIL".equalsIgnoreCase(intent.requestedAction())
                    ? semanticSceneDetail(context, intent, conversation)
                    : semanticRead(context, intent, "scenes", reads.listScenes(context), conversation);
            case "AUTOMATION_QUERY" -> "DETAIL".equalsIgnoreCase(intent.requestedAction())
                    ? semanticAutomationDetail(context, intent, conversation)
                    : semanticRead(context, intent, "automations", reads.listAutomations(context), conversation);
            case "RECOMMENDATION_QUERY" -> semanticRead(context, intent, "recommendations", reads.listRecommendations(context), conversation);
            case "EXPLAIN_RECOMMENDATION" -> semanticRead(context, intent, "recommendation explanation",
                    reads.recommendationExplanation(context, new AssistantToolDtos.RecommendationExplanationInput(intent.recommendationReference())), conversation);
            case "DEVICE_ACTION_REQUEST" -> semanticDevicePresentation(context, conversationId, intent, conversation);
            case "SCHEDULE_ACTION_REQUEST" -> semanticSchedulePresentation(context, conversationId, sourceText, intent, conversation);
            case "SCENE_ACTION_REQUEST" -> semanticScenePresentation(context, conversationId, sourceText, intent, conversation);
            case "AUTOMATION_ACTION_REQUEST" -> semanticAutomationPresentation(context, conversationId, intent, conversation);
            case "WORKFLOW_REQUEST" -> semanticWorkflowPresentation(context, conversationId, intent, conversation);
            case "CONVERSATION" -> text(localized(intent.responseLanguage(), "I’m here to help with your authorized CASAHOST property."));
            default -> unrecognizedSemanticIntent(intent.responseLanguage());
        };
    }

    /**
     * An unrecognized semantic category is not evidence that a resolved
     * device lacks a capability. Keep it as a clarification instead of
     * reporting a false capability rejection.
     */
    static Presentation unrecognizedSemanticIntent(String language) {
        return new Presentation("CLARIFICATION", UUID.randomUUID().toString(),
                localized(language, "I could not understand that request. Please rephrase it or add a detail."),
                Map.of("reason", "UNRECOGNIZED_SEMANTIC_INTENT"));
    }

    /** Only the canonical action service's post-resolution capability result may use this response. */
    static boolean isGenuineUnsupportedCapability(AssistantToolDtos.DeviceActionProposalEnvelope proposal) {
        return proposal != null && "BLOCKED".equalsIgnoreCase(proposal.outcome())
                && "CAPABILITY_NOT_SUPPORTED".equals(proposal.message());
    }

    static Presentation unsupportedCapability(String language) {
        return new Presentation("SAFE_ERROR", UUID.randomUUID().toString(),
                localized(language, "I could not map that request to a supported CASAHOST capability."),
                Map.of("reason", "UNSUPPORTED_CAPABILITY"));
    }

    private Presentation unrecognizedRequest(String text) {
        return new Presentation("CLARIFICATION", UUID.randomUUID().toString(),
                localized(AssistantLanguagePolicy.requestLanguage(text, "UNKNOWN"),
                        "I could not understand that request. Please rephrase it or add a detail."),
                Map.of("reason", "UNRECOGNIZED_REQUEST"));
    }

    private Presentation cancelPendingSemantic(AssistantToolContextService.ContextRecord context,
                                               Conversation conversation, String language) {
        AssistantStructuredContext pending = conversation.structuredContext().snapshot();
        if (pending.pendingProposalId() == null) {
            return text(localized(language, "There is no pending plan to cancel."));
        }
        UUID proposalId;
        try { proposalId = UUID.fromString(pending.pendingProposalId()); }
        catch (IllegalArgumentException ignored) { conversation.structuredContext().update(pending.clearPending()); return text(localized(language, "There is no pending plan to cancel.")); }
        AssistantMutationState state = runtime.scopedWithoutContext(proposalId, context.ownerId(), context.propertyId()).orElse(null);
        if (state == null) {
            conversation.structuredContext().update(pending.clearPending());
            return text(localized(language, "There is no pending plan to cancel."));
        }
        switch (state.getKind()) {
            case "DEVICE" -> actions.cancel(context, proposalId);
            case "SCHEDULE" -> creations.cancelSchedule(context.contextId(), proposalId);
            case "SCHEDULE_UPDATE" -> persistentSchedules.cancel(context, proposalId);
            case "SCENE" -> creations.cancelScene(context.contextId(), proposalId);
            case "SCENE_RUN" -> existingScenes.cancel(context, proposalId);
            case "AUTOMATION" -> automations.cancel(context, proposalId);
            case "MIXED" -> mixedWorkflows.cancel(context, proposalId);
            default -> workflows.cancel(context, proposalId);
        }
        conversation.structuredContext().update(pending.clearPending());
        persistStructuredContext(conversation);
        markProposalState(conversation, proposalId, "CANCELLED");
        return new Presentation("TEXT", UUID.randomUUID().toString(), localized(language, "Cancelled. Nothing was changed."), Map.of("status", "CANCELLED"));
    }

    private Presentation semanticRead(AssistantToolContextService.ContextRecord context, AssistantIntent intent,
                                      String subject, AssistantToolDtos.ToolEnvelope result, Conversation conversation) {
        if (conversation != null) {
            AssistantStructuredContext current = conversation.structuredContext().snapshot();
            if (result.data() instanceof List<?>) {
                current = current.withResultSet(safeResultReferences(result.data()), context.propertyId());
            } else {
                String reference = singleCanonicalReadReference(result.data());
                if (reference != null) current = current.withReadReference(null, reference, context.propertyId());
            }
            conversation.structuredContext().update(current);
        }
        return text(localizedRead(intent.responseLanguage(), subject),
                Map.of("tool", result.tool(), "outcome", result.outcome(), "data", result.data() == null ? Map.of() : result.data(),
                        "candidates", result.candidates() == null ? List.of() : result.candidates(),
                        "message", result.message() == null ? "" : result.message()));
    }

    private Presentation semanticSceneDetail(AssistantToolContextService.ContextRecord context,
                                             AssistantIntent intent, Conversation conversation) {
        Long id = resolveListedSceneId(context, intent.deviceReference());
        if (id == null) return clarification(localized(intent.responseLanguage(), "Please clarify the room or device."));
        return semanticRead(context, intent, "scene", reads.sceneDetail(context, id), conversation);
    }

    private Presentation semanticAutomationDetail(AssistantToolContextService.ContextRecord context,
                                                  AssistantIntent intent, Conversation conversation) {
        Long id = resolveListedAutomationId(context, intent.deviceReference());
        if (id == null) return clarification(localized(intent.responseLanguage(), "Please clarify the room or device."));
        return semanticRead(context, intent, "automation", reads.automationDetail(context, id), conversation);
    }

    private Presentation semanticAutomationPresentation(AssistantToolContextService.ContextRecord context,
                                                        UUID conversationId, AssistantIntent intent,
                                                        Conversation conversation) {
        String action = intent.requestedAction() == null ? "" : intent.requestedAction().toUpperCase(Locale.ROOT);
        if (!Set.of("CREATE", "UPDATE", "ENABLE", "DISABLE", "DELETE").contains(action))
            return unsupportedCapability(intent.responseLanguage());
        Long targetId = "CREATE".equals(action) ? null : resolveListedAutomationId(context, intent.deviceReference());
        if (!"CREATE".equals(action) && targetId == null)
            return clarification(localized(intent.responseLanguage(), "Please identify one automation to change."));
        var prior = conversation.structuredContext().snapshot();
        if ("AUTOMATION".equals(prior.pendingKind()) && prior.pendingProposalId() != null) {
            try { automations.cancel(context, UUID.fromString(prior.pendingProposalId())); }
            catch (IllegalArgumentException ignored) { /* malformed conversational hint has no authority */ }
        }
        var proposal = automations.propose(context, conversationId, action, targetId, intent.automationSpec());
        conversation.structuredContext().update(prior.withPending(proposal.proposalId().toString(),
                "AUTOMATION", proposal.expiresAt(), context.propertyId()));
        Map<String, Object> metadata = new LinkedHashMap<>();
        metadata.put("proposalId", proposal.proposalId().toString());
        metadata.put("action", action);
        metadata.put("automationReference", targetId == null ? "" : "automation:" + targetId);
        metadata.put("name", proposal.draft() == null ? "" : proposal.draft().getName());
        metadata.put("expiresAt", proposal.expiresAt().toString());
        metadata.put("confirmationState", "PENDING_CONFIRMATION");
        return new Presentation("AUTOMATION_PROPOSAL", UUID.randomUUID().toString(),
                localized(intent.responseLanguage(), "I prepared this automation change for your confirmation."),
                Map.of("automationProposal", metadata));
    }

    private Long resolveListedSceneId(AssistantToolContextService.ContextRecord context, String reference) {
        Long typed = typedResourceId(reference, "scene");
        if (typed != null) return typed;
        if (reference == null || reference.isBlank()) return null;
        Object data = reads.listScenes(context).data();
        if (!(data instanceof List<?> values)) return null;
        List<Long> matches = values.stream().filter(AssistantToolDtos.SceneView.class::isInstance)
                .map(AssistantToolDtos.SceneView.class::cast)
                .filter(item -> item.name().equalsIgnoreCase(reference.trim()))
                .map(item -> typedResourceId(item.reference(), "scene"))
                .filter(Objects::nonNull).toList();
        return matches.size() == 1 ? matches.get(0) : null;
    }

    private Long resolveListedAutomationId(AssistantToolContextService.ContextRecord context, String reference) {
        Long typed = typedResourceId(reference, "automation");
        if (typed != null) return typed;
        if (reference == null || reference.isBlank()) return null;
        Object data = reads.listAutomations(context).data();
        if (!(data instanceof List<?> values)) return null;
        List<Long> matches = values.stream().filter(AssistantToolDtos.AutomationView.class::isInstance)
                .map(AssistantToolDtos.AutomationView.class::cast)
                .filter(item -> item.name().equalsIgnoreCase(reference.trim()))
                .map(item -> typedResourceId(item.reference(), "automation"))
                .filter(Objects::nonNull).toList();
        return matches.size() == 1 ? matches.get(0) : null;
    }

    private Long resolveListedScheduleId(AssistantToolContextService.ContextRecord context, String reference) {
        Long typed = typedResourceId(reference, "schedule");
        if (typed != null) return typed;
        if (reference == null || reference.isBlank()) return null;
        Object data = reads.listSchedules(context).data();
        if (!(data instanceof List<?> values)) return null;
        List<Long> matches = values.stream().filter(AssistantToolDtos.ScheduleView.class::isInstance)
                .map(AssistantToolDtos.ScheduleView.class::cast)
                .filter(item -> item.name().equalsIgnoreCase(reference.trim()))
                .map(item -> typedResourceId(item.reference(), "schedule"))
                .filter(Objects::nonNull).toList();
        return matches.size() == 1 ? matches.get(0) : null;
    }

    private Long typedResourceId(String reference, String kind) {
        if (reference == null || !reference.matches(java.util.regex.Pattern.quote(kind) + ":[1-9][0-9]*")) return null;
        try { return Long.valueOf(reference.substring(kind.length() + 1)); }
        catch (NumberFormatException ignored) { return null; }
    }

    /** Render bounded semantic read summaries in the typed Owner language. */
    private String localizedRead(String language, String subject) {
        String value = subject == null ? "information" : subject;
        if (language == null) return "Here is the latest verified " + value + " for this property.";
        return switch (language.toUpperCase(Locale.ROOT)) {
            case "FRENCH" -> "Voici les informations vérifiées sur " + readSubject(value, "FRENCH") + " pour cette propriété.";
            case "ARABIC" -> "هذه المعلومات الموثوقة حول " + readSubject(value, "ARABIC") + " في هذا العقار.";
            case "DARIJA_ARABIC" -> "هادي المعلومات الموثوقة على " + readSubject(value, "DARIJA_ARABIC") + " فهاد الدار.";
            case "DARIJA_LATIN" -> "Hadi ma3loumat m2akkda 3la " + readSubject(value, "DARIJA_LATIN") + " f had ddar.";
            case "DARIJA_MIXED_FRENCH" -> "Hadi les infos vérifiées 3la " + readSubject(value, "DARIJA_MIXED_FRENCH") + " f had propriété.";
            default -> "Here is the latest verified " + value + " for this property.";
        };
    }

    private String readSubject(String subject, String language) {
        int index = switch (subject) {
            case "next schedule" -> 0;
            case "schedules" -> 1;
            case "scenes", "scene" -> 2;
            case "automations", "automation" -> 3;
            default -> 4;
        };
        return switch (language) {
            case "FRENCH" -> new String[]{"le prochain horaire", "les horaires", "les scènes", "les automatisations", "cette information"}[index];
            case "ARABIC" -> new String[]{"الجدول القادم", "الجداول", "المشاهد", "الأتمتة", "هذه المعلومات"}[index];
            case "DARIJA_ARABIC" -> new String[]{"البرنامج الجاي", "البرامج", "المشاهد", "الأوتوماسيون", "هاد المعلومات"}[index];
            case "DARIJA_LATIN" -> new String[]{"l'programme jay", "les programmes", "les scenes", "l'automatisation", "had lma3loumat"}[index];
            default -> new String[]{"le prochain horaire", "les horaires", "les scènes", "les automatisations", "had les infos"}[index];
        };
    }

    private Presentation semanticDeviceRead(AssistantToolContextService.ContextRecord context, AssistantIntent intent, Conversation conversation) {
        if (intent.deviceReference() == null || intent.deviceReference().isBlank()) {
            return semanticRead(context, intent, "devices", reads.listDevices(context, new AssistantToolDtos.ListDevicesInput(
                    intent.roomReference(), null, null, 50)), conversation);
        }
        AssistantToolDtos.ToolEnvelope result = reads.deviceState(context,
                new AssistantToolDtos.DeviceStateInput(intent.roomReference(), intent.deviceReference()));
        if (conversation != null && result.data() instanceof AssistantToolDtos.DeviceStateView view
                && view.device() != null && !view.device().isBlank()) {
            // Persist the canonical, property-scoped room returned by Spring
            // for the already-authorized device.  The provider's room hint is
            // conversational only (for example, "the bedroom") and must not
            // become the durable follow-up binding when the domain has a
            // different display name.  If the canonical lookup cannot prove
            // a unique room, retain no room rather than falling back to a
            // fuzzy/provider-supplied value.
            String resolvedRoom = reads.exactAuthorizedDeviceRoom(context, view.device());
            conversation.structuredContext().update(conversation.structuredContext().snapshot()
                    .withReadReference(resolvedRoom, view.device(), context.propertyId()));
        }
        return semanticRead(context, intent, "device state", result, conversation);
    }

    private Presentation semanticDevicePresentation(AssistantToolContextService.ContextRecord context, UUID conversationId,
                                                     AssistantIntent intent, Conversation conversation) {
        String action = intent.requestedAction() == null ? "" : intent.requestedAction().toUpperCase(Locale.ROOT);
        String canonicalRoom = reads.exactAuthorizedDeviceRoom(context, intent.deviceReference());
        String roomReference = canonicalRoom != null && !canonicalRoom.isBlank() ? canonicalRoom : intent.roomReference();
        if (conversation != null && canonicalRoom != null && !canonicalRoom.isBlank()) {
            conversation.structuredContext().update(conversation.structuredContext().snapshot()
                    .withReadReference(canonicalRoom, intent.deviceReference(), context.propertyId()));
        }
        if (action.isBlank() || roomReference == null || roomReference.isBlank()
                || intent.deviceReference() == null || intent.deviceReference().isBlank()) {
            return semanticClarification(nonBlank(intent.clarificationQuestion(), localized(intent.responseLanguage(), "Please specify the room and device.")),
                    conversation, "REFERENCE_REQUIRES_CLARIFICATION", List.of());
        }
        if ("UNLOCK".equals(action)) {
            return new Presentation("SAFE_ERROR", UUID.randomUUID().toString(),
                    localized(intent.responseLanguage(), "Door unlocking is not available through CasaHost Assistant."),
                    Map.of("reason", "ACCESS_ACTION_BLOCKED"));
        }
        UUID proposalId = UUID.randomUUID();
        Object value = intent.parameterValue();
        var input = new AssistantToolDtos.DeviceActionProposalInput(
                proposalId, conversationId, roomReference, intent.deviceReference(), action, action, value,
                Instant.now().plusSeconds(120), "owner-assistant-semantic");
        var proposal = actions.propose(context, input);
        if (!"PROPOSED".equals(proposal.outcome()) || proposal.proposal() == null) {
            if (isGenuineUnsupportedCapability(proposal)) {
                return unsupportedCapability(intent.responseLanguage());
            }
            String message = AssistantLanguagePolicy.ownerText(proposal.message(), intent.responseLanguage(), localized(intent.responseLanguage(), "I could not resolve one authorized device."));
            Map<String, Object> metadata = new LinkedHashMap<>();
            metadata.put("reason", "RESOURCE_RESOLUTION_REQUIRES_CLARIFICATION");
            metadata.put("outcome", proposal.outcome());
            metadata.put("candidates", proposal.candidates() == null ? List.of() : proposal.candidates());
            metadata.put("contextVersion", conversation.structuredContext().snapshot().contextVersion());
            return new Presentation("CLARIFICATION", UUID.randomUUID().toString(), message, Map.copyOf(metadata));
        }
        var view = proposal.proposal();
        conversation.structuredContext().update(conversation.structuredContext().snapshot().withPending(proposalId.toString(), "DEVICE", view.expiresAt(), context.propertyId()));
        boolean direct = AssistantConfirmationPolicyV3.classifyDevice(
                action,
                intent.temporalExpression() != null && !intent.temporalExpression().isBlank(),
                false) == AssistantConfirmationPolicyV3.Decision.NO_CONFIRMATION_REQUIRED;
        if (direct) {
            AssistantToolDtos.DeviceActionResult result;
            try {
                result = actions.confirm(context, proposalId);
            } finally {
                // The temporary proposal is confirmed synchronously in this
                // low-risk path. It must not survive as pending confirmation.
                conversation.structuredContext().update(
                        conversation.structuredContext().snapshot().clearPending());
            }
            boolean completed = "DEVICE_CONFIRMED".equals(result.resultStatus());
            boolean pending = "COMMAND_PENDING".equals(result.resultStatus());
            String message = completed
                    ? localized(intent.responseLanguage(), "The authorized device action was completed through CASAHOST.")
                    : pending
                        ? localized(intent.responseLanguage(), "The device command was sent. I am waiting for the device to confirm it.")
                        : localized(intent.responseLanguage(), "I could not prepare that safely. Please clarify the request.");
            return new Presentation(completed ? "DEVICE_ACTION_RESULT" : pending ? "DEVICE_ACTION_PENDING" : "SAFE_ERROR", UUID.randomUUID().toString(),
                    message, Map.of("deviceResult", Map.of("status", result.resultStatus(), "deviceName", result.deviceReference(),
                            "requestId", result.executionId(), "action", result.action(), "value", result.value() == null ? "" : result.value())));
        }
        return new Presentation("DEVICE_ACTION_PROPOSAL", UUID.randomUUID().toString(),
                localized(intent.responseLanguage(), "I prepared this action for your confirmation."),
                Map.of("deviceProposal", Map.of("proposalId", proposalId.toString(), "propertyName", "Active property",
                        "roomName", view.roomReference(), "deviceName", view.deviceReference(), "action", view.normalizedAction(),
                        "value", view.normalizedValue() == null ? "" : view.normalizedValue(),
                        "confirmationState", "PENDING_CONFIRMATION", "expiresAt", view.expiresAt().toString())));
    }

    private Presentation semanticWorkflowPresentation(AssistantToolContextService.ContextRecord context, UUID conversationId,
                                                       AssistantIntent intent, Conversation conversation) {
        if (intent.workflowSteps() != null && intent.workflowSteps().stream().anyMatch(step -> step != null
                && ("CREATE_SCHEDULE".equals(step.stepType()) || "SCHEDULE_MUTATION".equals(step.stepType())))) {
            return semanticMixedWorkflowPresentation(context, conversationId, intent, conversation);
        }
        if (intent.workflowSteps() == null || intent.workflowSteps().isEmpty() || intent.workflowSteps().size() > 5) {
            return clarification(localized(intent.responseLanguage(), "Please narrow this to at most five device actions."));
        }
        List<AssistantWorkflowDtos.StepInput> steps = new ArrayList<>();
        int order = 1;
        for (var step : intent.workflowSteps()) {
            if (step == null || step.propertyContextReference() == null
                    || !String.valueOf(context.propertyId()).equals(step.propertyContextReference())
                    || !"DEVICE_ACTION".equals(step.stepType())
                    || step.roomReference() == null || step.deviceReference() == null) {
                return new Presentation("SAFE_ERROR", UUID.randomUUID().toString(),
                        localized(intent.responseLanguage(), "That workflow contains a step that cannot be validated safely."),
                        Map.of("reason", "WORKFLOW_STEP_INVALID"));
            }
            Map<String, Object> arguments = step.arguments() == null ? Map.of() : step.arguments();
            if (!Set.of("DEVICE_ACTION", "CREATE_SCHEDULE", "SCHEDULE_MUTATION").contains(step.stepType())) {
                return new Presentation("SAFE_ERROR", UUID.randomUUID().toString(),
                        localized(intent.responseLanguage(), "That workflow contains an unsupported step type."),
                        Map.of("reason", "WORKFLOW_STEP_TYPE_UNSUPPORTED"));
            }
            Object actionValue = arguments.getOrDefault("normalized_action", arguments.get("action"));
            if (actionValue == null) actionValue = arguments.get("requested_action");
            String action = actionValue == null ? null : String.valueOf(actionValue).toUpperCase(Locale.ROOT);
            if (action == null || !Set.of("TURN_ON", "TURN_OFF", "OPEN", "CLOSE", "SET_BRIGHTNESS", "SET_POSITION", "SET_TEMPERATURE", "SET_MODE", "SET_FAN_SPEED").contains(action)) {
                return new Presentation("SAFE_ERROR", UUID.randomUUID().toString(),
                        localized(intent.responseLanguage(), "That workflow contains an unsupported or blocked action."),
                        Map.of("reason", "WORKFLOW_ACTION_UNSUPPORTED"));
            }
            steps.add(new AssistantWorkflowDtos.StepInput(step.roomReference(), step.deviceReference(), action,
                    action, arguments.get("normalized_value"), order++));
        }
        UUID workflowId = UUID.randomUUID();
        var plan = workflows.propose(context, new AssistantWorkflowDtos.ProposalInput(
                workflowId, conversationId, steps, Instant.now().plusSeconds(600), "semantic-workflow-v1",
                "owner-assistant-semantic", false));
        conversation.structuredContext().update(conversation.structuredContext().snapshot().withPending(workflowId.toString(), "WORKFLOW", plan.expiresAt(), context.propertyId()));
        boolean allLowRisk = steps.stream().allMatch(step -> AssistantConfirmationPolicyV3.classifyDevice(
                step.normalizedAction(), false, false) == AssistantConfirmationPolicyV3.Decision.NO_CONFIRMATION_REQUIRED)
                && AssistantConfirmationPolicyV3.classifyWorkflow(true, false) == AssistantConfirmationPolicyV3.Decision.NO_CONFIRMATION_REQUIRED;
        if (allLowRisk) {
            var result = workflows.confirm(context, workflowId);
            return new Presentation("WORKFLOW_RESULT", UUID.randomUUID().toString(),
                    localized(intent.responseLanguage(), "The bounded workflow completed through CASAHOST."),
                    Map.of("workflow", workflowMetadata(result)));
        }
        return new Presentation("WORKFLOW_PREVIEW", UUID.randomUUID().toString(),
                localized(intent.responseLanguage(), "I prepared this bounded workflow for your confirmation."),
                Map.of("workflow", workflowMetadata(plan)));
    }

    /**
     * Converts the provider's bounded typed steps into the durable mixed plan.
     * No source-text parsing or provider confirmation decision is used here.
     */
    private Presentation semanticMixedWorkflowPresentation(AssistantToolContextService.ContextRecord context,
                                                            UUID conversationId, AssistantIntent intent,
                                                            Conversation conversation) {
        if (intent.workflowSteps() == null || intent.workflowSteps().isEmpty() || intent.workflowSteps().size() > 5) {
            return clarification(localized(intent.responseLanguage(), "Please narrow this to at most five actions."));
        }
        List<AssistantMixedWorkflowDtos.StepInput> steps = new ArrayList<>();
        int order = 1;
        var property = propertyAccess.getAuthorizedPropertyForOwner(context.ownerId(), context.propertyId());
        for (var step : intent.workflowSteps()) {
            if (step == null || step.propertyContextReference() == null
                    || !String.valueOf(context.propertyId()).equals(step.propertyContextReference())
                    || step.roomReference() == null || step.deviceReference() == null) {
                return new Presentation("SAFE_ERROR", UUID.randomUUID().toString(),
                        localized(intent.responseLanguage(), "That workflow contains a step that cannot be validated safely."),
                        Map.of("reason", "WORKFLOW_STEP_INVALID"));
            }
            Map<String, Object> arguments = step.arguments() == null ? Map.of() : step.arguments();
            Object actionValue = arguments.getOrDefault("normalized_action", arguments.get("action"));
            if (actionValue == null) actionValue = arguments.get("requested_action");
            String action = actionValue == null ? null : String.valueOf(actionValue).toUpperCase(Locale.ROOT);
            String type = "CREATE_SCHEDULE".equals(step.stepType()) || "SCHEDULE_MUTATION".equals(step.stepType())
                    ? AssistantMixedWorkflowDtos.SCHEDULE_MUTATION_STEP : AssistantMixedWorkflowDtos.DEVICE_ACTION_STEP;
            if (action == null || !Set.of("TURN_ON", "TURN_OFF", "OPEN", "CLOSE", "SET_BRIGHTNESS", "SET_POSITION", "SET_TEMPERATURE", "SET_MODE", "SET_FAN_SPEED").contains(action)) {
                return new Presentation("SAFE_ERROR", UUID.randomUUID().toString(),
                        localized(intent.responseLanguage(), "That workflow contains an unsupported or blocked action."),
                        Map.of("reason", "WORKFLOW_ACTION_UNSUPPORTED"));
            }
            AssistantCreationDtos.TemporalInput temporal = null;
            if (AssistantMixedWorkflowDtos.SCHEDULE_MUTATION_STEP.equals(type)) {
                Object rawTime = arguments.get("local_time");
                if (rawTime == null) rawTime = arguments.get("time");
                if (rawTime == null) rawTime = intent.temporalExpression();
                LocalTime localTime = parseTime(String.valueOf(rawTime));
                if (localTime == null) return clarification(localized(intent.responseLanguage(), "Please specify the schedule's local time."));
                String recurrence = String.valueOf(arguments.getOrDefault("recurrence_type", "DAILY"));
                temporal = new AssistantCreationDtos.TemporalInput(recurrence, localTime, property.getTimezone(), LocalDate.now(), null, List.of(), intent.temporalExpression());
            }
            steps.add(new AssistantMixedWorkflowDtos.StepInput(type, step.roomReference(), step.deviceReference(), action,
                    action, arguments.get("normalized_value"), temporal, order++));
        }
        UUID pendingPlanId = null;
        AssistantStructuredContext prior = conversation.structuredContext().snapshot();
        if ("MIXED".equals(prior.pendingKind()) && prior.pendingProposalId() != null) {
            try { pendingPlanId = UUID.fromString(prior.pendingProposalId()); } catch (IllegalArgumentException ignored) { /* stale hint is ignored */ }
        }
        UUID planId = pendingPlanId == null ? UUID.randomUUID() : pendingPlanId;
        var planInput = new AssistantMixedWorkflowDtos.ProposalInput(
                planId, conversationId, steps, Instant.now().plusSeconds(600),
                pendingPlanId == null ? "semantic-mixed-plan-v1" : "semantic-mixed-plan-v1.modified",
                "owner-assistant-semantic");
        var plan = pendingPlanId == null ? mixedWorkflows.propose(context, planInput) : mixedWorkflows.modify(context, planId, planInput);
        conversation.structuredContext().update(conversation.structuredContext().snapshot().withPending(plan.planId().toString(), "MIXED", plan.expiresAt(), context.propertyId()));
        return new Presentation("WORKFLOW_PREVIEW", UUID.randomUUID().toString(),
                localized(intent.responseLanguage(), "I prepared this combined plan for your confirmation."),
                Map.of("workflow", mixedWorkflowMetadata(plan), "confirmationState", "PENDING_CONFIRMATION"));
    }

    private Presentation semanticSchedulePresentation(AssistantToolContextService.ContextRecord context, UUID conversationId,
                                                      String sourceText, AssistantIntent intent, Conversation conversation) {
        String requestedAction = canonicalAction(intent.requestedAction(), sourceText);
        if ("UPDATE".equals(requestedAction)) {
            Long scheduleId = resolveListedScheduleId(context, intent.deviceReference());
            LocalTime newTime = intent.temporalExpression() == null ? null : parseTime("at " + intent.temporalExpression());
            if (scheduleId == null || newTime == null)
                return clarification(localized(intent.responseLanguage(), "Please specify the target and local time."));
            AssistantStructuredContext prior = conversation.structuredContext().snapshot();
            if ("SCHEDULE_UPDATE".equals(prior.pendingKind()) && prior.pendingProposalId() != null) {
                try { persistentSchedules.cancel(context, UUID.fromString(prior.pendingProposalId())); }
                catch (IllegalArgumentException ignored) { /* an invalid hint grants no authority */ }
            }
            var proposal = persistentSchedules.proposeTimeUpdate(context, conversationId, scheduleId, newTime);
            conversation.structuredContext().update(prior.withPending(proposal.proposalId().toString(),
                    "SCHEDULE_UPDATE", proposal.expiresAt(), context.propertyId()));
            return new Presentation("SCHEDULE_UPDATE_PROPOSAL", UUID.randomUUID().toString(),
                    localized(intent.responseLanguage(), "I prepared this schedule update for your confirmation."),
                    Map.of("scheduleUpdate", Map.of("proposalId", proposal.proposalId().toString(),
                            "scheduleReference", "schedule:" + scheduleId, "localTime", newTime.toString(),
                            "expectedVersion", String.valueOf(proposal.expectedVersion()), "expiresAt", proposal.expiresAt().toString(),
                            "confirmationState", "PENDING_CONFIRMATION")));
        }
        if (intent.roomReference() == null || intent.deviceReference() == null || requestedAction == null
                || intent.temporalExpression() == null || intent.temporalExpression().isBlank()) {
            return clarification(nonBlank(intent.clarificationQuestion(), localized(intent.responseLanguage(), "Please specify the target and local time.")));
        }
        String action = requestedAction;
        if (!Set.of("TURN_ON", "TURN_OFF", "OPEN", "CLOSE", "SET_BRIGHTNESS", "SET_POSITION", "SET_TEMPERATURE", "SET_MODE", "SET_FAN_SPEED").contains(action)) {
            return new Presentation("SAFE_ERROR", UUID.randomUUID().toString(), localized(intent.responseLanguage(), "That scheduled action is not supported."), Map.of("reason", "SCHEDULE_ACTION_UNSUPPORTED"));
        }
        LocalTime time = parseTime("at " + intent.temporalExpression());
        if (time == null) return clarification(localized(intent.responseLanguage(), "What local time should this schedule use?"));
        var property = propertyAccess.getAuthorizedPropertyForOwner(context.ownerId(), context.propertyId());
        var temporal = new AssistantCreationDtos.TemporalInput("DAILY", time, property.getTimezone(), LocalDate.now(), null, List.of(), intent.temporalExpression());
        UUID proposalId = UUID.randomUUID();
        var input = new AssistantCreationDtos.ScheduleProposalInput(proposalId, conversationId, "Assistant schedule", null, null, null,
                intent.roomReference(), intent.deviceReference(), action, action, intent.parameterValue(), temporal, true,
                Instant.now().plusSeconds(120), 1, "owner-assistant-semantic", String.valueOf(context.propertyId()), "PENDING_CONFIRMATION", "PROPOSED");
        var result = creations.proposeSchedule(context.contextId(), input);
        if (!"PROPOSED".equals(result.outcome())) return clarification(localized(intent.responseLanguage(), "I could not validate this schedule target."));
        conversation.structuredContext().update(conversation.structuredContext().snapshot().withPending(proposalId.toString(), "SCHEDULE", input.expiresAt(), context.propertyId()));
        return new Presentation("SCHEDULE_PROPOSAL", UUID.randomUUID().toString(), localized(intent.responseLanguage(), "I prepared this schedule for your confirmation."),
                Map.of("scheduleProposal", Map.of("proposalId", proposalId.toString(), "propertyName", property.getName(),
                        "deviceName", intent.deviceReference(), "action", action, "recurrence", "Every day", "localTime", time.toString(),
                        "timezone", property.getTimezone(), "expiresAt", input.expiresAt().toString(), "confirmationState", "PENDING_CONFIRMATION")));
    }

    private Presentation semanticScenePresentation(AssistantToolContextService.ContextRecord context, UUID conversationId,
                                                   String sourceText, AssistantIntent intent, Conversation conversation) {
        if ("RUN".equalsIgnoreCase(intent.requestedAction()) || "EXECUTE".equalsIgnoreCase(intent.requestedAction())) {
            Long sceneId = resolveListedSceneId(context, intent.deviceReference());
            if (sceneId == null) return clarification(sceneRunMessage(intent.responseLanguage(), "TARGET_REQUIRED"));
            var prepared = existingScenes.prepare(context, conversationId, sceneId);
            if ("BLOCKED".equals(prepared.status())) return new Presentation("SAFE_ERROR", UUID.randomUUID().toString(),
                    sceneRunMessage(intent.responseLanguage(), "BLOCKED"),
                    Map.of("reason", "SCENE_RUN_BLOCKED"));
            if ("SUBMITTED".equals(prepared.status())) return new Presentation("SCENE_RUN_RESULT", UUID.randomUUID().toString(),
                    sceneRunMessage(intent.responseLanguage(), "SUBMITTED"),
                    Map.of("sceneRunResult", Map.of("sceneReference", "scene:" + sceneId,
                            "executionId", prepared.executionId(), "status", "SUBMITTED")));
            conversation.structuredContext().update(conversation.structuredContext().snapshot().withPending(
                    prepared.proposalId().toString(), "SCENE_RUN", prepared.expiresAt(), context.propertyId()));
            return new Presentation("SCENE_RUN_PROPOSAL", UUID.randomUUID().toString(),
                    sceneRunMessage(intent.responseLanguage(), "PROPOSED"),
                    Map.of("sceneRun", Map.of("proposalId", prepared.proposalId().toString(),
                            "sceneReference", "scene:" + sceneId, "sceneName", prepared.sceneName(),
                            "risk", prepared.risk(), "expiresAt", prepared.expiresAt().toString(),
                            "confirmationState", "PENDING_CONFIRMATION")));
        }
        String requestedAction = canonicalAction(intent.requestedAction(), sourceText);
        if (intent.roomReference() == null || intent.deviceReference() == null || requestedAction == null) {
            return clarification(nonBlank(intent.clarificationQuestion(), localized(intent.responseLanguage(), "Please specify the scene action target.")));
        }
        String action = requestedAction;
        if ("UNLOCK".equals(action) || !Set.of("TURN_ON", "TURN_OFF", "OPEN", "CLOSE", "SET_BRIGHTNESS", "SET_POSITION", "SET_TEMPERATURE", "SET_MODE", "SET_FAN_SPEED").contains(action)) {
            return new Presentation("SAFE_ERROR", UUID.randomUUID().toString(), localized(intent.responseLanguage(), "That scene action is not supported."), Map.of("reason", "SCENE_ACTION_UNSUPPORTED"));
        }
        var property = propertyAccess.getAuthorizedPropertyForOwner(context.ownerId(), context.propertyId());
        UUID proposalId = UUID.randomUUID();
        Object sceneValue = intent.parameterValue() == null ? mapper.createObjectNode() : intent.parameterValue();
        var actionInput = new AssistantCreationDtos.SceneActionInput(1, intent.roomReference(), intent.deviceReference(), action, action, sceneValue);
        var sceneInput = new AssistantCreationDtos.SceneProposalInput(proposalId, conversationId, "Assistant scene", List.of(actionInput),
                Instant.now().plusSeconds(120), 1, "owner-assistant-semantic", String.valueOf(context.propertyId()), "PENDING_CONFIRMATION", "PROPOSED");
        var result = creations.proposeScene(context.contextId(), sceneInput);
        if (!"PROPOSED".equals(result.outcome())) return clarification(localized(intent.responseLanguage(), "I could not validate this scene action."));
        conversation.structuredContext().update(conversation.structuredContext().snapshot().withPending(proposalId.toString(), "SCENE", sceneInput.expiresAt(), context.propertyId()));
        return new Presentation("SCENE_PROPOSAL", UUID.randomUUID().toString(), localized(intent.responseLanguage(), "I prepared this scene for your confirmation."),
                Map.of("sceneProposal", Map.of("proposalId", proposalId.toString(), "propertyName", property.getName(), "sceneName", sceneInput.displayName(),
                        "actions", List.of(Map.of("deviceName", intent.deviceReference(), "roomName", intent.roomReference(), "action", action)),
                        "expiresAt", sceneInput.expiresAt().toString(), "confirmationState", "PENDING_CONFIRMATION")));
    }

    /**
     * CREATE is the intent-level operation for schedule/scene creation.  The
     * embedded device operation is derived only from the typed request text;
     * if it is absent we fail closed instead of guessing a physical action.
     */
    private String canonicalAction(String requestedAction, String sourceText) {
        String action = requestedAction == null ? "" : requestedAction.toUpperCase(Locale.ROOT);
        if (!"CREATE".equals(action)) return action.isBlank() ? null : action;
        String text = sourceText == null ? "" : sourceText.toLowerCase(Locale.ROOT);
        if (containsAny(text, "turn off", "switch off", "tfi", "طفي", "éteins", "eteins", "طفئ")) return "TURN_OFF";
        if (containsAny(text, "turn on", "switch on", "allume", "ch3el", "شعل")) return "TURN_ON";
        if (containsAny(text, "close", "ferme", "sed", "سد", "rideau", "curtain")) return "CLOSE";
        if (containsAny(text, "open", "ouvre", "7ell", "فتح")) return "OPEN";
        if (containsAny(text, "brightness", "luminosité", "سطوع")) return "SET_BRIGHTNESS";
        if (containsAny(text, "position", "نص", "nss")) return "SET_POSITION";
        if (containsAny(text, "temperature", "température", "clim", "مكيف") && text.matches(".*\\d+.*")) return "SET_TEMPERATURE";
        return null;
    }

    static String sceneRunMessage(String language, String state) {
        String selected = language == null ? "ENGLISH" : language.toUpperCase(Locale.ROOT);
        return switch (selected) {
            case "FRENCH" -> switch (state) {
                case "TARGET_REQUIRED" -> "Précisez la scène existante à lancer.";
                case "BLOCKED" -> "Cette scène ne peut pas être lancée en sécurité par l’assistant.";
                case "PROPOSED" -> "J’ai préparé le lancement de cette scène pour votre confirmation.";
                case "SUBMITTED" -> "Le lancement de la scène a été transmis pour exécution.";
                default -> "La scène n’a pas pu être lancée en sécurité.";
            };
            case "ARABIC" -> switch (state) {
                case "TARGET_REQUIRED" -> "حدد المشهد الموجود الذي تريد تشغيله.";
                case "BLOCKED" -> "لا يمكن تشغيل هذا المشهد بأمان عبر المساعد.";
                case "PROPOSED" -> "جهزت تشغيل هذا المشهد لتأكيدك.";
                case "SUBMITTED" -> "تم إرسال طلب تشغيل المشهد للتنفيذ.";
                default -> "تعذر تشغيل المشهد بأمان.";
            };
            case "DARIJA_ARABIC" -> switch (state) {
                case "TARGET_REQUIRED" -> "حدد ليا المشهد اللي بغيتي تشغلو.";
                case "BLOCKED" -> "هاد المشهد ما نقدرش نشغلو بأمان من المساعد.";
                case "PROPOSED" -> "وجدت تشغيل هاد المشهد وباقي تأكيدك.";
                case "SUBMITTED" -> "تصيفط طلب تشغيل هاد المشهد للتنفيذ.";
                default -> "ما قدرناش نشغلو هاد المشهد بأمان.";
            };
            case "DARIJA_LATIN" -> switch (state) {
                case "TARGET_REQUIRED" -> "3afak 7edded scene li bghiti tche3elha.";
                case "BLOCKED" -> "Had scene ma n9droch nche3loha b aman men l'assistant.";
                case "PROPOSED" -> "Wjdt tche3il had scene w ba9i t2kid dyalk.";
                case "SUBMITTED" -> "Tseft talab tche3il had scene bach yetnfed.";
                default -> "Ma 9dernach nche3lo had scene b aman.";
            };
            case "DARIJA_MIXED_FRENCH", "DARIJA_FRENCH" -> switch (state) {
                case "TARGET_REQUIRED" -> "3afak précise la scène li bghiti lancer.";
                case "BLOCKED" -> "Had scène ma n9droch lancer b sécurité men l'assistant.";
                case "PROPOSED" -> "Wjdt le lancement dyal had scène w ba9i confirmation dyalk.";
                case "SUBMITTED" -> "Tseft la demande de lancement dyal had scène.";
                default -> "Ma 9dernach lancer had scène b sécurité.";
            };
            default -> switch (state) {
                case "TARGET_REQUIRED" -> "Please identify one existing scene.";
                case "BLOCKED" -> "This scene cannot be run safely through the Assistant.";
                case "PROPOSED" -> "I prepared this scene run for your confirmation.";
                case "SUBMITTED" -> "The scene execution was submitted for processing.";
                default -> "The scene could not be run safely.";
            };
        };
    }

    static String localized(String language, String english) {
        if (language == null) return english;
        return switch (language.toUpperCase(Locale.ROOT)) {
            case "FRENCH" -> switch (english) {
                case "Please clarify the room or device." -> "Précisez la pièce ou l’appareil.";
                case "Please specify the room and device." -> "Précisez la pièce et l’appareil.";
                case "I could not resolve one authorized device." -> "Je n’ai pas réussi à identifier l’appareil demandé. Précisez la pièce ou l’appareil.";
                case "I could not map that request to a supported CASAHOST capability." -> "Je n’ai pas pu associer cette demande à une capacité CASAHOST prise en charge.";
                case "I could not understand that request. Please rephrase it or add a detail." -> "Je n’ai pas compris cette demande. Reformulez-la ou ajoutez une précision.";
                case "I’m here to help with your authorized CASAHOST property." -> "Je suis là pour vous aider avec votre propriété CASAHOST autorisée.";
                case "The authorized device action was completed through CASAHOST." -> "L’action autorisée a été exécutée par CASAHOST.";
                case "The device command was sent. I am waiting for the device to confirm it." -> "La commande a été envoyée. J’attends la confirmation de l’appareil.";
                case "I prepared this action for your confirmation." -> "J’ai préparé cette action pour votre confirmation.";
                case "I prepared this schedule for your confirmation." -> "J’ai préparé cet horaire pour votre confirmation.";
                case "I prepared this schedule update for your confirmation." -> "J’ai préparé la modification de cet horaire pour votre confirmation.";
                case "The schedule update was processed." -> "La modification de l’horaire a été traitée.";
                case "I prepared this scene for your confirmation." -> "J’ai préparé cette scène pour votre confirmation.";
                case "I prepared this automation change for your confirmation." -> "J’ai préparé cette modification d’automatisation pour votre confirmation.";
                case "The automation change was completed." -> "La modification de l’automatisation est terminée.";
                case "I could not complete that automation change." -> "Je n’ai pas pu terminer cette modification d’automatisation.";
                case "Please identify one automation to change." -> "Veuillez préciser l’automatisation à modifier.";
                case "The bounded workflow completed through CASAHOST." -> "Le workflow borné a été exécuté par CASAHOST.";
                case "I prepared this bounded workflow for your confirmation." -> "J’ai préparé ce workflow borné pour votre confirmation.";
                case "I prepared this combined plan for your confirmation." -> "J’ai préparé ce plan combiné pour votre confirmation.";
                case "There is no pending plan to cancel." -> "Aucun plan en attente à annuler.";
                case "Cancelled. Nothing was changed." -> "Annulé. Aucun changement n’a été effectué.";
                case "I couldn’t cancel this operation safely." -> "Je n’ai pas pu annuler cette opération en toute sécurité.";
                case "Door unlocking is not available through CasaHost Assistant." -> "Le déverrouillage des portes n’est pas disponible via l’assistant CasaHost.";
                case "The assistant is temporarily unavailable. Please try again later." -> "L’assistant est temporairement indisponible. Réessayez plus tard.";
                case "I could not prepare that safely. Please clarify the request." -> "Je n’ai pas pu préparer cela en toute sécurité. Veuillez préciser votre demande.";
                case "This conversation changed. Please review the latest state and try again." -> "Cette conversation a changé. Vérifiez son état actuel, puis réessayez.";
                case "Your device request was accepted." -> "La demande concernant votre appareil a été acceptée.";
                case "Your schedule was created." -> "Votre horaire a été créé.";
                case "I could not complete that schedule." -> "La programmation n’a pas pu être terminée. Précisez la demande.";
                case "Your scene was created. It was not run." -> "Votre scène a été créée, sans être lancée.";
                case "I could not complete that scene." -> "Je n’ai pas pu terminer cette scène.";
                case "The requested workflow completed." -> "Les actions demandées ont été réalisées.";
                case "The workflow stopped before all requested steps were completed." -> "Le processus s’est arrêté avant la fin de toutes les actions demandées.";
                case "The combined plan completed." -> "Le plan combiné a été réalisé.";
                case "The combined plan stopped before all requested steps were completed." -> "Le plan combiné s’est arrêté avant la fin de toutes les actions demandées.";
                case "This operation is not enabled." -> "Cette opération n’est pas disponible.";
                case "Tell me what you would like to check in your property." -> "Dites-moi ce que vous souhaitez vérifier dans votre propriété.";
                case "I could not resolve a unique authorized device for that request. Please be more specific." -> "Je n’ai pas identifié un seul appareil autorisé. Précisez votre demande.";
                case "What local time should this schedule use?" -> "Quelle heure locale souhaitez-vous pour cette programmation ?";
                case "I could not validate a unique schedule target. Please clarify the room or device." -> "Je n’ai pas identifié une seule cible pour la programmation. Précisez la pièce ou l’appareil.";
                case "One or more scene actions could not be resolved. Please clarify the device." -> "Je n’ai pas pu identifier les appareils de la scène. Précisez l’appareil.";
                default -> english;
            };
            case "ARABIC" -> switch (english) {
                case "Please clarify the room or device." -> "حدد الغرفة أو الجهاز من فضلك.";
                case "Please specify the room and device." -> "يرجى تحديد الغرفة والجهاز.";
                case "I could not resolve one authorized device." -> "لم أتمكن من تحديد الجهاز المقصود. يرجى تحديد الغرفة أو الجهاز.";
                case "I could not map that request to a supported CASAHOST capability." -> "لم أستطع ربط هذا الطلب بقدرة مدعومة في CASAHOST.";
                case "I could not understand that request. Please rephrase it or add a detail." -> "لم أفهم هذا الطلب. يرجى إعادة صياغته أو إضافة توضيح.";
                case "I’m here to help with your authorized CASAHOST property." -> "أنا هنا لمساعدتك في عقارك المصرح به في CASAHOST.";
                case "The authorized device action was completed through CASAHOST." -> "تم تنفيذ الإجراء المصرح به عبر CASAHOST.";
                case "The device command was sent. I am waiting for the device to confirm it." -> "تم إرسال أمر الجهاز. أنتظر تأكيد الجهاز.";
                case "I prepared this action for your confirmation." -> "أعددت هذا الإجراء لتأكيده.";
                case "I prepared this schedule for your confirmation." -> "أعددت هذا الجدول لتأكيده.";
                case "I prepared this schedule update for your confirmation." -> "أعددت تعديل هذا الجدول لتأكيده.";
                case "The schedule update was processed." -> "تمت معالجة تعديل الجدول.";
                case "I prepared this scene for your confirmation." -> "أعددت هذا المشهد لتأكيده.";
                case "I prepared this automation change for your confirmation." -> "أعددت تغيير الأتمتة لتأكيده.";
                case "The automation change was completed." -> "اكتمل تغيير الأتمتة.";
                case "I could not complete that automation change." -> "تعذر إكمال تغيير الأتمتة.";
                case "Please identify one automation to change." -> "يرجى تحديد الأتمتة المراد تغييرها.";
                case "The bounded workflow completed through CASAHOST." -> "اكتملت الخطوات المحددة عبر CASAHOST.";
                case "I prepared this bounded workflow for your confirmation." -> "أعددت هذه الخطوات المحددة لتأكيدها.";
                case "I prepared this combined plan for your confirmation." -> "أعددت هذه الخطة المجمعة لتأكيدها.";
                case "There is no pending plan to cancel." -> "لا توجد خطة معلقة لإلغائها.";
                case "Cancelled. Nothing was changed." -> "تم الإلغاء ولم يتغير أي شيء.";
                case "I couldn’t cancel this operation safely." -> "تعذر إلغاء هذه العملية بأمان.";
                case "Door unlocking is not available through CasaHost Assistant." -> "فتح الأبواب غير متاح عبر مساعد CASAHOST.";
                case "The assistant is temporarily unavailable. Please try again later." -> "المساعد غير متاح مؤقتاً. يرجى المحاولة لاحقاً.";
                case "I could not prepare that safely. Please clarify the request." -> "تعذر إعداد ذلك بأمان. يرجى توضيح الطلب.";
                case "This conversation changed. Please review the latest state and try again." -> "تغيرت هذه المحادثة. يرجى مراجعة حالتها الحالية ثم المحاولة مجدداً.";
                case "Your device request was accepted." -> "تم قبول طلب الجهاز.";
                case "Your schedule was created." -> "تم إنشاء الجدول.";
                case "I could not complete that schedule." -> "تعذر إكمال إعداد الجدول.";
                case "Your scene was created. It was not run." -> "تم إنشاء المشهد ولم يتم تشغيله.";
                case "I could not complete that scene." -> "تعذر إكمال إعداد المشهد.";
                case "The requested workflow completed." -> "اكتملت الإجراءات المطلوبة.";
                case "The workflow stopped before all requested steps were completed." -> "توقفت الإجراءات قبل إكمال جميع الخطوات المطلوبة.";
                case "The combined plan completed." -> "اكتملت الخطة المجمعة.";
                case "The combined plan stopped before all requested steps were completed." -> "توقفت الخطة المجمعة قبل إكمال جميع الخطوات المطلوبة.";
                case "This operation is not enabled." -> "هذا الإجراء غير متاح.";
                case "Tell me what you would like to check in your property." -> "أخبرني بما تريد التحقق منه في عقارك.";
                case "I could not resolve a unique authorized device for that request. Please be more specific." -> "تعذر تحديد جهاز واحد مسموح به. يرجى توضيح طلبك.";
                case "What local time should this schedule use?" -> "ما الوقت المحلي الذي تريده لهذا الجدول؟";
                case "I could not validate a unique schedule target. Please clarify the room or device." -> "تعذر تحديد هدف واحد للجدول. يرجى توضيح الغرفة أو الجهاز.";
                case "One or more scene actions could not be resolved. Please clarify the device." -> "تعذر تحديد أجهزة المشهد. يرجى توضيح الجهاز.";
                default -> english;
            };
            case "DARIJA_ARABIC" -> switch (english) {
                case "Please clarify the room or device." -> "وضح ليا الغرفة ولا الجهاز عافاك.";
                case "Please specify the room and device." -> "حدد ليا الغرفة والجهاز عافاك.";
                case "I could not resolve one authorized device." -> "ما قدرتش نحدد الجهاز اللي قصدتي. وضح ليا الغرفة ولا الجهاز عافاك.";
                case "I could not map that request to a supported CASAHOST capability." -> "ما قدرتش نربط هاد الطلب بإمكانية مدعومة فـ CASAHOST.";
                case "I could not understand that request. Please rephrase it or add a detail." -> "ما فهمتش هاد الطلب. عاود صياغتو ولا زيد شي توضيح عافاك.";
                case "I’m here to help with your authorized CASAHOST property." -> "أنا هنا باش نعاونك فالعقار ديالك المسموح به فـ CASAHOST.";
                case "The authorized device action was completed through CASAHOST." -> "تنفذ هاد الإجراء المسموح به عبر CASAHOST.";
                case "The device command was sent. I am waiting for the device to confirm it." -> "تصيفط الأمر للجهاز. كنستنى الجهاز يأكد التنفيذ.";
                case "I prepared this action for your confirmation." -> "وجدت ليك هاد الإجراء باش تأكدو.";
                case "I prepared this schedule for your confirmation." -> "وجدت ليك هاد البرنامج باش تأكدو.";
                case "I prepared this schedule update for your confirmation." -> "وجدت ليك تبديل هاد البرنامج باش تأكدو.";
                case "The schedule update was processed." -> "تدار تبديل هاد البرنامج.";
                case "I prepared this scene for your confirmation." -> "وجدت ليك هاد المشهد باش تأكدو.";
                case "I prepared this automation change for your confirmation." -> "وجدت ليك تبديل ديال الأوتوماسيون باش تأكدو.";
                case "The automation change was completed." -> "تكمل تبديل الأوتوماسيون.";
                case "I could not complete that automation change." -> "ما قدرتش نكمل تبديل الأوتوماسيون.";
                case "Please identify one automation to change." -> "حدد ليا شنو الأوتوماسيون اللي بغيتي تبدل.";
                case "The bounded workflow completed through CASAHOST." -> "تكملو هاد الخطوات المحددة عبر CASAHOST.";
                case "I prepared this bounded workflow for your confirmation." -> "وجدت ليك هاد الخطوات باش تأكدهم.";
                case "I prepared this combined plan for your confirmation." -> "وجدت ليك هاد الخطة المجمعة باش تأكدها.";
                case "There is no pending plan to cancel." -> "ما كاين حتى خطة باقية باش تلغيها.";
                case "Cancelled. Nothing was changed." -> "تلغات هاد الخطة وما تبدل والو.";
                case "I couldn’t cancel this operation safely." -> "ما قدرتش نلغي هاد العملية بأمان.";
                case "Door unlocking is not available through CasaHost Assistant." -> "فتح الباب ماشي متاح عبر مساعد CASAHOST.";
                case "The assistant is temporarily unavailable. Please try again later." -> "هاد المساعد ما متاحش دابا. عاود جرب من بعد.";
                case "I could not prepare that safely. Please clarify the request." -> "ما قدرتش نوجد هاد الطلب بأمان. وضحو ليا عافاك.";
                case "This conversation changed. Please review the latest state and try again." -> "تبدلات هاد المحادثة. راجع الحالة ديالها وعاود جرب.";
                case "Your device request was accepted." -> "تقبل الطلب ديال الجهاز ديالك.";
                case "Your schedule was created." -> "تصاوب ليك هاد البرنامج.";
                case "I could not complete that schedule." -> "ما قدرتش نكمل إعداد هاد البرنامج.";
                case "Your scene was created. It was not run." -> "تصاوب ليك هاد المشهد وما تشغلش.";
                case "I could not complete that scene." -> "ما قدرتش نكمل إعداد هاد المشهد.";
                case "The requested workflow completed." -> "تكملو هاد الخطوات اللي طلبتي.";
                case "The workflow stopped before all requested steps were completed." -> "توقفو هاد الخطوات قبل ما يكملو كاملين.";
                case "The combined plan completed." -> "تكملات هاد الخطة المجمعة.";
                case "The combined plan stopped before all requested steps were completed." -> "توقفات هاد الخطة المجمعة قبل ما تكمل.";
                case "This operation is not enabled." -> "هاد العملية ما متاحاش.";
                case "Tell me what you would like to check in your property." -> "قول ليا شنو بغيتي نتأكد ليك منو فالدار ديالك.";
                case "I could not resolve a unique authorized device for that request. Please be more specific." -> "ما قدرتش نحدد جهاز واحد مسموح به. وضح ليا الطلب عافاك.";
                case "What local time should this schedule use?" -> "فاش من وقت محلي بغيتي هاد البرنامج؟";
                case "I could not validate a unique schedule target. Please clarify the room or device." -> "ما قدرتش نحدد هدف واحد للبرنامج. وضح ليا الغرفة ولا الجهاز عافاك.";
                case "One or more scene actions could not be resolved. Please clarify the device." -> "ما قدرتش نحدد أجهزة المشهد. وضح ليا الجهاز عافاك.";
                default -> english;
            };
            case "DARIJA_LATIN" -> switch (english) {
                case "Please clarify the room or device." -> "3afak 7edded lbit wla ldevice.";
                case "Please specify the room and device." -> "3afak 7edded lia lbit w ldevice.";
                case "I could not resolve one authorized device." -> "Ma9dertch n3ref chno kat9sed. 3afak wedded lia lbit wla device.";
                case "I could not map that request to a supported CASAHOST capability." -> "Ma9dertch nrbet had talab b chi capability md3ouma f CASAHOST.";
                case "I could not understand that request. Please rephrase it or add a detail." -> "Ma fhemtch had talab. 3awed ktbo wla zid chi tawdih 3afak.";
                case "I’m here to help with your authorized CASAHOST property." -> "Ana hna bach n3awnk f ddar dyalk li masmou7 lik biha f CASAHOST.";
                case "The authorized device action was completed through CASAHOST." -> "Tnffed dakchi li masmou7 bih f CASAHOST.";
                case "The device command was sent. I am waiting for the device to confirm it." -> "Tsift l'amr ldevice. Kanstenna y2kked lia l'exécution.";
                case "I prepared this action for your confirmation." -> "Wjdt lik had l'action bach t2kked.";
                case "I prepared this schedule for your confirmation." -> "Wjdt lik had schedule bach t2kked.";
                case "I prepared this schedule update for your confirmation." -> "Wjdt lik tbdel dyal had schedule bach t2kked.";
                case "The schedule update was processed." -> "Tdar tbdel dyal had schedule.";
                case "I prepared this scene for your confirmation." -> "Wjdt lik had scene bach t2kked.";
                case "I prepared this automation change for your confirmation." -> "Wjdt lik tbdel dyal l'automatisation bach t2kked.";
                case "The automation change was completed." -> "Tkmmel tbdel dyal l'automatisation.";
                case "I could not complete that automation change." -> "Ma9dertch nkmmel tbdel dyal l'automatisation.";
                case "Please identify one automation to change." -> "3afak 7edded l'automatisation li bghiti tbdel.";
                case "The bounded workflow completed through CASAHOST." -> "Tkmlo lkhoutwat lm7doda f CASAHOST.";
                case "I prepared this bounded workflow for your confirmation." -> "Wjdt lik had workflow lm7doud bach t2kked.";
                case "I prepared this combined plan for your confirmation." -> "Wjdt lik had plan lmjme3 bach t2kked 3lih.";
                case "There is no pending plan to cancel." -> "Ma kayn 7ta plan ba9i bach tlghih.";
                case "Cancelled. Nothing was changed." -> "Tlgha had talab, ma tbdel walo.";
                case "I couldn’t cancel this operation safely." -> "Ma9dertch nlaghi had l'opération b aman.";
                case "Door unlocking is not available through CasaHost Assistant." -> "7ell lbab machi available f CasaHost Assistant.";
                case "The assistant is temporarily unavailable. Please try again later." -> "Ma kaykhdemch l'assistant daba. 3awed jareb mn be3d.";
                case "I could not prepare that safely. Please clarify the request." -> "Ma9dertch nwjed had talab b aman. 3afak wedded chno bghiti.";
                case "This conversation changed. Please review the latest state and try again." -> "Had lconversation tbdelat. Chof akher state w 3awed jareb.";
                case "Your device request was accepted." -> "T9bel talab dyal device dyalk.";
                case "Your schedule was created." -> "Wjdt lik had schedule dyalk.";
                case "I could not complete that schedule." -> "Ma9dertch nkemmel had schedule.";
                case "Your scene was created. It was not run." -> "Wjdt lik had scene dyalk, walakin ma tcheghlatch.";
                case "I could not complete that scene." -> "Ma9dertch nkemmel had scene.";
                case "The requested workflow completed." -> "Tkmlo lkhoutwat li tlbti.";
                case "The workflow stopped before all requested steps were completed." -> "Lkhoutwat wa9fo qbel ma ykmlou.";
                case "The combined plan completed." -> "Tkmlo lkhoutwat dyal plan lmjme3.";
                case "The combined plan stopped before all requested steps were completed." -> "Lkhoutwat dyal plan lmjme3 wa9fo qbel ma ykmlou.";
                case "This operation is not enabled." -> "Had l'opération machi mtaha.";
                case "Tell me what you would like to check in your property." -> "Goul lia chno bghiti nchecki lik f ddar dyalk.";
                case "I could not resolve a unique authorized device for that request. Please be more specific." -> "Ma9dertch n3ref device wa7ed masmou7 bih. 3afak wedded talab dyalk.";
                case "What local time should this schedule use?" -> "Fach men wa9t local bghiti had schedule?";
                case "I could not validate a unique schedule target. Please clarify the room or device." -> "Ma9dertch n3ref target wa7ed dyal schedule. 3afak wedded lia lbit wla device.";
                case "One or more scene actions could not be resolved. Please clarify the device." -> "Ma9dertch n3ref devices dyal scene. 3afak wedded lia device.";
                default -> english;
            };
            case "DARIJA_MIXED_FRENCH", "DARIJA_FRENCH" -> switch (english) {
                case "Please clarify the room or device." -> "3afak précise la pièce ou l'appareil.";
                case "Please specify the room and device." -> "3afak précise la pièce et l'appareil.";
                case "I could not resolve one authorized device." -> "Ma9dertch identifier l'appareil li 9sditi. 3afak précise la pièce ou l'appareil.";
                case "I could not map that request to a supported CASAHOST capability." -> "Ma9dertch associer had demande à une capacité CASAHOST prise en charge.";
                case "I could not understand that request. Please rephrase it or add a detail." -> "Ma fhemtch had demande. Reformule-la ou zid chi précision 3afak.";
                case "I’m here to help with your authorized CASAHOST property." -> "Ana hna bach n3awnk f propriété dyalk autorisée f CASAHOST.";
                case "The authorized device action was completed through CASAHOST." -> "L'action autorisée tnfedat via CASAHOST.";
                case "The device command was sent. I am waiting for the device to confirm it." -> "L'amr tsift l'appareil. Kanstenna confirmation dyal l'exécution.";
                case "I prepared this action for your confirmation." -> "Wjdt lik had l'action pour ta confirmation.";
                case "I prepared this schedule for your confirmation." -> "Wjdt lik had horaire pour ta confirmation.";
                case "I prepared this schedule update for your confirmation." -> "Wjdt lik modification dyal had horaire pour ta confirmation.";
                case "The schedule update was processed." -> "La modification dyal had horaire ttraitat.";
                case "I prepared this scene for your confirmation." -> "Wjdt lik had scène pour ta confirmation.";
                case "I prepared this automation change for your confirmation." -> "Wjdt lik modification dyal l'automatisation pour ta confirmation.";
                case "The automation change was completed." -> "Modification dyal l'automatisation tkemmlat.";
                case "I could not complete that automation change." -> "Ma9dertch nkmmel modification dyal l'automatisation.";
                case "Please identify one automation to change." -> "3afak précise l'automatisation li bghiti tbdel.";
                case "The bounded workflow completed through CASAHOST." -> "Tkmlo les étapes autorisées via CASAHOST.";
                case "I prepared this bounded workflow for your confirmation." -> "Wjdt lik had workflow limité pour ta confirmation.";
                case "I prepared this combined plan for your confirmation." -> "Wjdt lik had plan combiné pour la confirmation dyalk, 3afak t2kked 3lih.";
                case "There is no pending plan to cancel." -> "Ma kayn 7ta plan en attente bach tlghih.";
                case "Cancelled. Nothing was changed." -> "Ma kayn 7ta plan à annuler pour le moment.";
                case "I couldn’t cancel this operation safely." -> "Ma9dertch annuler had opération en toute sécurité.";
                case "Door unlocking is not available through CasaHost Assistant." -> "Déverrouiller lbab machi disponible via CasaHost Assistant.";
                case "The assistant is temporarily unavailable. Please try again later." -> "L'assistant ma disponiblech temporairement. Réessaie plus tard.";
                case "I could not prepare that safely. Please clarify the request." -> "Ma9dertch préparer had demande en toute sécurité. 3afak précise-la.";
                case "This conversation changed. Please review the latest state and try again." -> "Had conversation tbdelat. Vérifie l'état actuel puis réessaie.";
                case "Your device request was accepted." -> "T9bel la demande dyal device dyalk.";
                case "Your schedule was created." -> "Wjdt lik had horaire dyalk.";
                case "I could not complete that schedule." -> "Ma9dertch nkemmel had horaire dyalk.";
                case "Your scene was created. It was not run." -> "Wjdt lik la scène dyalk, walakin ma tcheghlatch.";
                case "I could not complete that scene." -> "Ma9dertch nkemmel la scene dyalk.";
                case "The requested workflow completed." -> "Tkmlo les actions li tlbti.";
                case "The workflow stopped before all requested steps were completed." -> "Les étapes wa9fo qbel ma tkmlo, 3afak précise chno ba9i.";
                case "The combined plan completed." -> "Tkmlo les étapes dyal plan lmjme3.";
                case "The combined plan stopped before all requested steps were completed." -> "Les étapes dyal plan lmjme3 wa9fo qbel ma tkmlo.";
                case "This operation is not enabled." -> "Had l'opération machi disponible.";
                case "Tell me what you would like to check in your property." -> "Goul lia chno bghiti nchecki lik f propriété dyalk.";
                case "I could not resolve a unique authorized device for that request. Please be more specific." -> "Ma9dertch n3ref device wa7ed masmou7 bih. 3afak précise talab dyalk.";
                case "What local time should this schedule use?" -> "Fach men wa9t local bghiti had horaire?";
                case "I could not validate a unique schedule target. Please clarify the room or device." -> "Ma9dertch n3ref target wa7ed dyal horaire. 3afak précise la pièce ou l'appareil.";
                case "One or more scene actions could not be resolved. Please clarify the device." -> "Ma9dertch n3ref les appareils dyal scène. 3afak précise l'appareil.";
                default -> english;
            };
            default -> english;
        };
    }

    private String nonBlank(Object value, String fallback) {
        if (value == null) return fallback;
        String text = String.valueOf(value).trim();
        return text.isBlank() ? fallback : text;
    }

    private Presentation devicePresentation(AssistantToolContextService.ContextRecord context, UUID conversationId, String normalized) {
        String action = containsAny(normalized, "turn on", "allume", "شعل", "ch3el") ? "TURN_ON" : containsAny(normalized, "close", "sed", "سد") ? "CLOSE" : "TURN_OFF";
        String device = containsAny(normalized, "curtain", "rideau", "ريدو") ? "rideau" : containsAny(normalized, "ac", "clim", "climatiseur", "كليم") ? "clim" : "daw";
        String room = containsAny(normalized, "bedroom", "chambre", "bit n3as", "bit n3ass", "bit neass", "bit ne3as", "بيت النعاس") ? "bedroom" : "salon";
        UUID proposalId = UUID.randomUUID();
        long proposalTtlSeconds = normalized.contains("expired") || normalized.contains("short lived") ? 6 : 120;
        var input = new AssistantToolDtos.DeviceActionProposalInput(proposalId, conversationId, room, device, action, action, null, Instant.now().plusSeconds(proposalTtlSeconds), "owner-assistant");
        var proposal = actions.propose(context, input);
        String language = AssistantLanguagePolicy.requestLanguage(normalized, "UNKNOWN");
        if (!"PROPOSED".equals(proposal.outcome()) || proposal.proposal() == null) return text(localized(language, "I could not resolve a unique authorized device for that request. Please be more specific."), Map.of("outcome", proposal.outcome(), "candidates", proposal.candidates()));
        var view = proposal.proposal();
        return new Presentation("DEVICE_ACTION_PROPOSAL", UUID.randomUUID().toString(), localized(language, "I prepared this action for your confirmation."), Map.of("deviceProposal", Map.of("proposalId", proposalId.toString(), "propertyName", "Active property", "roomName", view.roomReference(), "deviceName", view.deviceReference(), "action", view.normalizedAction(), "confirmationState", "PENDING_CONFIRMATION", "expiresAt", view.expiresAt().toString())));
    }

    private Presentation schedulePresentation(AssistantToolContextService.ContextRecord context, UUID conversationId, String normalized) {
        LocalTime time = parseTime(normalized);
        String language = AssistantLanguagePolicy.requestLanguage(normalized, "UNKNOWN");
        if (time == null) return clarification(localized(language, "What local time should this schedule use?"));
        var property = propertyAccess.getAuthorizedPropertyForOwner(context.ownerId(), context.propertyId());
        String room = containsAny(normalized, "bedroom", "chambre", "bit n3as", "بيت النعاس") ? "bedroom" : "salon";
        String device = containsAny(normalized, "clim", "climatiseur", "ac", "كليم") ? "clim" : containsAny(normalized, "rideau", "curtain", "ريدو") ? "rideau" : "daw";
        String action = containsAny(normalized, "turn on", "allume", "شعل", "ch3el") ? "TURN_ON" : "TURN_OFF";
        UUID proposalId = UUID.randomUUID();
        var temporal = new AssistantCreationDtos.TemporalInput("DAILY", time, property.getTimezone(), LocalDate.now(), null, List.of(), normalized);
        var input = new AssistantCreationDtos.ScheduleProposalInput(proposalId, conversationId, "Assistant schedule", null, null, null, room, device, action, action, null, temporal, true, Instant.now().plusSeconds(120), 1, "owner-assistant", String.valueOf(context.propertyId()), "PENDING_CONFIRMATION", "PROPOSED");
        var result = creations.proposeSchedule(context.contextId(), input);
        if (!"PROPOSED".equals(result.outcome())) return clarification(localized(language, "I could not validate a unique schedule target. Please clarify the room or device."));
        return new Presentation("SCHEDULE_PROPOSAL", UUID.randomUUID().toString(), localized(language, "I prepared this schedule for your confirmation."), Map.of("scheduleProposal", Map.of("proposalId", proposalId.toString(), "propertyName", property.getName(), "deviceName", device, "action", action, "recurrence", "Every day", "localTime", time.toString(), "timezone", property.getTimezone(), "expiresAt", input.expiresAt().toString(), "confirmationState", "PENDING_CONFIRMATION")));
    }

    private Presentation scenePresentation(AssistantToolContextService.ContextRecord context, UUID conversationId, String normalized) {
        var property = propertyAccess.getAuthorizedPropertyForOwner(context.ownerId(), context.propertyId());
        String room = containsAny(normalized, "bedroom", "chambre", "bedtime", "bit n3as", "بيت النعاس") ? "bedroom" : "salon";
        String device = containsAny(normalized, "clim", "climatiseur", "ac", "كليم") ? "clim" : containsAny(normalized, "rideau", "curtain", "ريدو") ? "rideau" : "daw";
        String action = containsAny(normalized, "turn on", "allume", "شعل", "ch3el") ? "TURN_ON" : containsAny(normalized, "close", "sed", "سد") && !containsAny(normalized, "daw", "light", "ضو") ? "CLOSE" : "TURN_OFF";
        UUID proposalId = UUID.randomUUID();
        var sceneInput = new AssistantCreationDtos.SceneProposalInput(proposalId, conversationId, normalized.contains("bedtime") ? "Bedtime" : "Assistant scene", List.of(new AssistantCreationDtos.SceneActionInput(1, room, device, action, action, null)), Instant.now().plusSeconds(120), 1, "owner-assistant", String.valueOf(context.propertyId()), "PENDING_CONFIRMATION", "PROPOSED");
        var result = creations.proposeScene(context.contextId(), sceneInput);
        String language = AssistantLanguagePolicy.requestLanguage(normalized, "UNKNOWN");
        if (!"PROPOSED".equals(result.outcome())) return clarification(localized(language, "One or more scene actions could not be resolved. Please clarify the device."));
        return new Presentation("SCENE_PROPOSAL", UUID.randomUUID().toString(), localized(language, "I prepared this scene for your confirmation."), Map.of("sceneProposal", Map.of("proposalId", proposalId.toString(), "propertyName", property.getName(), "sceneName", sceneInput.displayName(), "actions", List.of(Map.of("deviceName", device, "roomName", room, "action", action)), "expiresAt", sceneInput.expiresAt().toString(), "confirmationState", "PENDING_CONFIRMATION")));
    }

    private Presentation workflowPresentation(AssistantToolContextService.ContextRecord context, UUID conversationId, String normalized) {
        String room = containsAny(normalized, "bedroom", "chambre", "bit n3as", "بيت النعاس") ? "bedroom" : "salon";
        String device = containsAny(normalized, "clim", "climatiseur", "ac", "كليم") ? "clim" : "daw";
        String action = containsAny(normalized, "turn on", "allume", "شعل", "ch3el") ? "TURN_ON" : "TURN_OFF";
        UUID workflowId = UUID.randomUUID();
        boolean simulateFailure = normalized.contains("partial failure");
        int stepCount = simulateFailure ? 3 : 1;
        List<AssistantWorkflowDtos.StepInput> steps = new ArrayList<>();
        for (int index = 0; index < stepCount; index++) {
            steps.add(new AssistantWorkflowDtos.StepInput(room, device, action, action, null, index + 1));
        }
        var plan = workflows.propose(context, new AssistantWorkflowDtos.ProposalInput(workflowId, conversationId, steps, Instant.now().plusSeconds(600), "1", "owner-assistant", simulateFailure));
        return new Presentation("WORKFLOW_PREVIEW", UUID.randomUUID().toString(), localized(AssistantLanguagePolicy.requestLanguage(normalized, "UNKNOWN"), "I prepared this bounded workflow for your confirmation."), Map.of("workflow", workflowMetadata(plan)));
    }

    private boolean isScheduleCreation(String text) {
        if (!containsAny(text, "schedule", "schedules", "planning", "horaire", "برنامج")) return false;
        if (containsAny(text, "what", "which", "chno", "شنو", "list", "show", "chof", "my", "mes", "li 3ndi", "dyal")) return false;
        return containsAny(text, "create", "crée", "program", "set", "turn", "allume", "éteins", "at ", "m3a", "avec", "à ", "مع", "dir", "sawb", "وجد");
    }
    private boolean isSceneCreation(String text) {
        if (!containsAny(text, "scene", "scène", "sawb", "صاوب", "create", "crée")) return false;
        return !containsAny(text, "what", "which", "chno", "شنو", "list", "show", "chof", "my", "mes", "li 3ndi", "dyal");
    }
    private boolean isWorkflowRequest(String text) { return containsAny(text, "prepare", "wjed", "وجد", "workflow", "and also") || (text.contains(" and ") && !text.contains("schedule") && !text.contains("scene")); }
    private boolean isDeviceStateQuery(String text) {
        return containsAny(text, "wach", "is ", "are ", "ch3al", "ch7al", "chhal", "chof", "check", "state", "status", "شاعل", "شعل", "كم")
                && containsAny(text, "daw", "do ", "dou ", "light", "lumiere", "lumière", "ضو", "clim", "rideau", "curtain");
    }
    private LocalTime parseTime(String text) {
        java.util.regex.Matcher matcher = java.util.regex.Pattern.compile("(?:at|m3a|avec|à|مع)\\s*(\\d{1,2})(?::(\\d{2}))?").matcher(text);
        boolean found = matcher.find();
        if (!found) {
            matcher = java.util.regex.Pattern.compile("\\b(\\d{1,2}):?(\\d{2})?\\s*(?:h|dlil|sba7)?\\b").matcher(text);
            found = matcher.find();
        }
        if (!found) return null;
        int hour = Integer.parseInt(matcher.group(1)); int minute = matcher.group(2) == null ? 0 : Integer.parseInt(matcher.group(2));
        if (text.contains("dlil") && hour < 12) hour += 12;
        return hour > 23 || minute > 59 ? null : LocalTime.of(hour, minute);
    }
    private String scheduleMessage(AssistantCreationDtos.ScheduleCreationResult result, String language) { return localized(language, "CREATED".equals(result.status()) ? "Your schedule was created." : "I could not complete that schedule."); }
    private Map<String, Object> scheduleMetadata(AssistantCreationDtos.ScheduleCreationResult result) { return Map.of("scheduleCreated", Map.of("proposalId", result.proposalId().toString(), "scheduleName", result.displayName(), "localTime", result.localTime() == null ? "" : result.localTime(), "timezone", result.timezone() == null ? "" : result.timezone(), "recurrence", result.recurrence() == null ? "" : result.recurrence())); }
    private String sceneMessage(AssistantCreationDtos.SceneCreationResult result, String language) { return localized(language, "CREATED".equals(result.status()) ? "Your scene was created. It was not run." : "I could not complete that scene."); }
    private Map<String, Object> sceneMetadata(AssistantCreationDtos.SceneCreationResult result) { return Map.of("sceneCreated", Map.of("proposalId", result.proposalId().toString(), "sceneName", result.displayName(), "actionCount", result.actionCount())); }
    private String workflowMessage(AssistantWorkflowDtos.ResultView result, String language) { return localized(language, "COMPLETED".equals(result.status()) ? "The requested workflow completed." : "The workflow stopped before all requested steps were completed."); }
    private String mixedWorkflowMessage(AssistantMixedWorkflowDtos.ResultView result, String language) { return localized(language, "COMPLETED".equals(result.status()) ? "The combined plan completed." : "The combined plan stopped before all requested steps were completed."); }
    private Map<String, Object> workflowMetadata(AssistantWorkflowDtos.PlanView view) { return Map.of("workflowId", view.workflowId().toString(), "proposalId", view.workflowId().toString(), "title", "CASAHOST workflow", "status", view.status(), "confirmationState", "PENDING_CONFIRMATION", "expiresAt", view.expiresAt().toString(), "steps", view.steps()); }
    private Map<String, Object> workflowMetadata(AssistantWorkflowDtos.ResultView view) { return Map.of("workflowId", view.workflowId().toString(), "title", "CASAHOST workflow", "status", view.status(), "steps", view.steps()); }
    private Map<String, Object> mixedWorkflowMetadata(AssistantMixedWorkflowDtos.PlanView view) { return Map.of("workflowId", view.planId().toString(), "proposalId", view.planId().toString(), "title", "CASAHOST combined plan", "status", view.status(), "planVersion", view.planVersion(), "confirmationState", "PENDING_CONFIRMATION", "expiresAt", view.expiresAt().toString(), "steps", view.steps()); }
    private Map<String, Object> mixedWorkflowMetadata(AssistantMixedWorkflowDtos.ResultView view) { return Map.of("workflowId", view.planId().toString(), "title", "CASAHOST combined plan", "status", view.status(), "steps", view.steps(), "completedCount", view.completedCount(), "failedCount", view.failedCount(), "skippedCount", view.skippedCount()); }
    private Presentation clarification(String message) { return new Presentation("CLARIFICATION", UUID.randomUUID().toString(), message, Map.of()); }
    private Presentation semanticClarification(String message, Conversation conversation, String reason, List<String> candidates) {
        Map<String, Object> metadata = new LinkedHashMap<>();
        metadata.put("reason", reason);
        metadata.put("candidates", candidates == null ? List.of() : List.copyOf(candidates));
        metadata.put("contextVersion", conversation.structuredContext().snapshot().contextVersion());
        return new Presentation("CLARIFICATION", UUID.randomUUID().toString(), message, Map.copyOf(metadata));
    }
    private Conversation ownedConversation(Long propertyId, UUID id, AuthenticatedPrincipal principal) {
        Conversation conversation = conversations.get(id);
        if (conversation == null && principal != null) {
            var persistedConversation = conversationStates.findByIdAndOwnerIdAndPropertyId(id, principal.getUserId(), propertyId).orElse(null);
            if (persistedConversation != null) {
                contexts.require(persistedConversation.getContextId());
                conversation = new Conversation(id, principal.getUserId(), propertyId, persistedConversation.getContextId(), persistedConversation.getCreatedAt(), new ArrayList<>(), new ContextHolder(readStructuredContext(persistedConversation.getSemanticContextJson(), propertyId)));
                conversations.put(id, conversation);
                trimConversationCache();
            }
        }
        if (conversation == null && principal != null) {
            AssistantMutationState pending = runtime.latestConversation(id, principal.getUserId(), propertyId).orElse(null);
            if (pending != null) {
                contexts.require(pending.getContextId());
                AssistantStructuredContext restored = AssistantStructuredContext.empty(propertyId)
                        .withPending(pending.getId().toString(), pending.getKind(), pending.getExpiresAt(), propertyId);
                conversation = new Conversation(id, principal.getUserId(), propertyId, pending.getContextId(), pending.getCreatedAt(), new ArrayList<>(List.of(presentationFor(pending))), new ContextHolder(restored));
                conversations.put(id, conversation);
                trimConversationCache();
            }
        }
        if (conversation == null || principal == null || !Objects.equals(conversation.ownerId(), principal.getUserId()) || !Objects.equals(conversation.propertyId(), propertyId)) throw conversationNotFound();
        contexts.require(conversation.contextId()); return conversation;
    }

    private CustomException conversationNotFound() {
        return new CustomException("Assistant conversation not found", org.springframework.http.HttpStatus.NOT_FOUND, "ASSISTANT_CONVERSATION_NOT_FOUND");
    }

    private ProposalRef durableProposal(UUID proposalId, Long ownerId, Long propertyId) {
        AssistantMutationState state = runtime.scopedWithoutContext(proposalId, ownerId, propertyId).orElse(null);
        return state == null ? null : new ProposalRef(proposalId, state.getKind(), state.getConversationId(), state.getOwnerId(), state.getPropertyId(), state.getContextId());
    }

    private List<Map<String, Object>> safeMixedStepViews(JsonNode steps) {
        if (steps == null || !steps.isArray()) return List.of();
        List<Map<String, Object>> result = new ArrayList<>();
        int fallbackOrder = 1;
        for (JsonNode step : steps) {
            int order = step.path("executionOrder").asInt(fallbackOrder++);
            JsonNode temporal = step.path("temporal");
            Map<String, Object> view = new LinkedHashMap<>();
            view.put("stepId", "step-" + order);
            view.put("order", order);
            view.put("stepType", step.path("stepType").asText(""));
            view.put("roomName", step.path("roomReference").asText(""));
            view.put("deviceName", step.path("deviceReference").asText(""));
            view.put("action", step.path("action").asText(""));
            view.put("value", step.path("value").isMissingNode() || step.path("value").isNull()
                    ? null : mapper.convertValue(step.path("value"), Object.class));
            view.put("localTime", temporal.path("localTime").isMissingNode() || temporal.path("localTime").isNull()
                    ? null : temporal.path("localTime").asText());
            view.put("timezone", temporal.path("timezone").isMissingNode() || temporal.path("timezone").isNull()
                    ? null : temporal.path("timezone").asText());
            view.put("status", "PENDING");
            view.put("detail", "Confirmation required for the complete plan");
            result.add(Collections.unmodifiableMap(view));
        }
        return List.copyOf(result);
    }

    private List<Map<String, Object>> safeWorkflowStepViews(JsonNode steps) {
        if (steps == null || !steps.isArray()) return List.of();
        List<Map<String, Object>> result = new ArrayList<>();
        int fallbackOrder = 1;
        for (JsonNode step : steps) {
            int order = step.path("order").asInt(step.path("executionOrder").asInt(fallbackOrder++));
            Map<String, Object> view = new LinkedHashMap<>();
            view.put("stepId", "step-" + order);
            view.put("order", order);
            view.put("roomName", firstText(step, "roomName", "roomReference"));
            view.put("deviceName", firstText(step, "deviceName", "deviceReference"));
            view.put("action", step.path("action").asText(""));
            view.put("value", step.path("value").isMissingNode() || step.path("value").isNull()
                    ? null : mapper.convertValue(step.path("value"), Object.class));
            view.put("status", step.path("status").asText("PENDING"));
            view.put("detail", step.path("detail").asText(""));
            result.add(Collections.unmodifiableMap(view));
        }
        return List.copyOf(result);
    }

    private String firstText(JsonNode node, String primary, String fallback) {
        String value = node.path(primary).asText("");
        return value.isBlank() ? node.path(fallback).asText("") : value;
    }

    static Presentation cancellationPresentation(String responseLanguage, String status) {
        boolean cancelled = "CANCELLED".equals(status);
        String message = cancelled ? "Cancelled. Nothing was changed." : "I couldn’t cancel this operation safely.";
        return new Presentation(cancelled ? "TEXT" : "SAFE_ERROR", UUID.randomUUID().toString(),
                localized(responseLanguage, message), cancelled ? Map.of() : Map.of("status", status));
    }

    private boolean isStaleMixedConfirmationTarget(Conversation conversation, ProposalRef proposal) {
        AssistantStructuredContext current = conversation.structuredContext().snapshot();
        String pendingId = current.pendingProposalId();
        if ("MIXED".equals(current.pendingKind())) {
            // Child device/schedule IDs are internal implementation details;
            // only the parent mixed plan is an Owner confirmation target.
            return !"MIXED".equals(proposal.kind()) || pendingId == null
                    || !pendingId.equals(proposal.proposalId().toString());
        }
        return "MIXED".equals(proposal.kind()) && (pendingId == null
                || !pendingId.equals(proposal.proposalId().toString()));
    }

    @org.springframework.scheduling.annotation.Scheduled(fixedDelayString = "${casahost.assistant.cache-cleanup-interval-ms:60000}")
    @PreAuthorize("permitAll()")
    void trimConversationCache() {
        if (conversations.size() <= MAX_CONVERSATION_CACHE) return;
        conversations.entrySet().stream()
                .sorted(Comparator.comparing(entry -> entry.getValue().createdAt()))
                .limit(Math.max(1, conversations.size() - MAX_CONVERSATION_CACHE))
                .map(Map.Entry::getKey)
                .forEach(conversations::remove);
    }

    private Presentation presentationFor(AssistantMutationState state) {
        String type = switch (state.getKind()) { case "DEVICE" -> "DEVICE_ACTION_PROPOSAL"; case "SCHEDULE" -> "SCHEDULE_PROPOSAL"; case "SCHEDULE_UPDATE" -> "SCHEDULE_UPDATE_PROPOSAL"; case "SCENE" -> "SCENE_PROPOSAL"; case "SCENE_RUN" -> "SCENE_RUN_PROPOSAL"; case "AUTOMATION" -> "AUTOMATION_PROPOSAL"; default -> "WORKFLOW_PREVIEW"; };
        String key = proposalMetadataKey(type);
        String idKey = type.equals("WORKFLOW_PREVIEW") ? "workflowId" : "proposalId";
        Map<String, Object> proposal = new LinkedHashMap<>();
        proposal.put(idKey, state.getId().toString()); proposal.put("expiresAt", state.getExpiresAt().toString());
        proposal.put("confirmationState", "MIXED".equals(state.getKind()) ? "PENDING_CONFIRMATION" : state.getStatus());
        try {
            JsonNode payload = mapper.readTree(state.getPayloadJson());
            if (type.equals("DEVICE_ACTION_PROPOSAL")) {
                JsonNode view = payload.path("view");
                proposal.put("roomName", view.path("roomReference").asText("")); proposal.put("deviceName", view.path("deviceReference").asText("")); proposal.put("action", view.path("normalizedAction").asText("")); proposal.put("value", view.path("normalizedValue").isMissingNode() || view.path("normalizedValue").isNull() ? null : view.path("normalizedValue").asText());
            } else if (type.equals("SCHEDULE_PROPOSAL")) {
                proposal.put("scheduleName", payload.path("displayName").asText("Assistant schedule")); proposal.put("deviceName", payload.path("deviceReference").asText("")); proposal.put("action", payload.path("normalizedAction").asText(""));
                JsonNode temporal = payload.path("temporal"); proposal.put("localTime", temporal.path("localTime").asText("")); proposal.put("timezone", temporal.path("timezone").asText("")); proposal.put("recurrence", temporal.path("recurrenceType").asText(""));
            } else if (type.equals("SCHEDULE_UPDATE_PROPOSAL")) {
                proposal.put("scheduleReference", "schedule:" + payload.path("scheduleId").asText(""));
                proposal.put("localTime", payload.path("localTime").asText(""));
                proposal.put("expectedVersion", payload.path("expectedVersion").asLong());
            } else if (type.equals("SCENE_PROPOSAL")) {
                proposal.put("sceneName", payload.path("displayName").asText("Assistant scene"));
                proposal.put("actions", mapper.convertValue(payload.path("actions"), List.class));
            } else if (type.equals("SCENE_RUN_PROPOSAL")) {
                proposal.put("sceneReference", "scene:" + payload.path("sceneId").asText(""));
                proposal.put("sceneName", "Existing scene");
                proposal.put("risk", "CONFIRMATION_REQUIRED");
            } else if (type.equals("AUTOMATION_PROPOSAL")) {
                proposal.put("action", payload.path("action").asText(""));
                proposal.put("automationReference", payload.path("ruleId").isNull() ? "" : "automation:" + payload.path("ruleId").asText(""));
                proposal.put("name", payload.path("draft").path("name").asText(""));
            } else if (type.equals("WORKFLOW_PREVIEW")) {
                proposal.put("workflowId", state.getId().toString()); proposal.put("title", "CASAHOST workflow"); proposal.put("status", payload.path("status").asText(state.getStatus()));
                if ("MIXED".equals(state.getKind())) {
                    proposal.put("title", "CASAHOST combined plan");
                    proposal.put("planVersion", payload.path("planVersion").asText("mixed-plan-v1"));
                    proposal.put("status", "READY_FOR_CONFIRMATION");
                    proposal.put("steps", safeMixedStepViews(payload.path("steps")));
                } else {
                    proposal.put("steps", safeWorkflowStepViews(payload.path("steps")));
                }
            }
        } catch (Exception ignored) { /* safe minimal pending card remains available */ }
        Map<String, Object> metadata = new LinkedHashMap<>(); metadata.put(key, proposal);
        return new Presentation(type, "durable-" + state.getId(), "A pending CASAHOST operation is ready to resume.", metadata);
    }
    private ConversationState state(Conversation conversation) {
        expirePending(conversation);
        List<Presentation> snapshot;
        synchronized (conversation.presentations()) {
            snapshot = conversation.presentations().stream().map(this::markExpired).toList();
        }
        Presentation pending = snapshot.stream().filter(item -> Set.of("DEVICE_ACTION_PROPOSAL", "SCHEDULE_PROPOSAL", "SCHEDULE_UPDATE_PROPOSAL", "SCENE_PROPOSAL", "SCENE_RUN_PROPOSAL", "AUTOMATION_PROPOSAL", "WORKFLOW_PREVIEW").contains(item.type()))
                .filter(item -> proposalIdOf(item).map(id -> activeProposal(id, conversation)).orElse(false))
                .reduce((first, second) -> second).orElse(null);
        Long version = conversationStates.findById(conversation.conversationId()).map(AssistantConversationState::getVersion).orElse(null);
        return new ConversationState(conversation.conversationId(), conversation.propertyId().toString(), "Active property", null,
                snapshot, pending, pending == null ? "READY" : "WAITING_FOR_CONFIRMATION", Instant.now(), version);
    }
    private void expirePending(Conversation conversation) {
        synchronized (conversation.presentations()) {
            conversation.presentations().forEach(item -> proposalIdOf(item).ifPresent(id -> {
                ProposalRef ref = durableProposal(id, conversation.ownerId(), conversation.propertyId());
                if (ref != null && activeProposal(id, conversation) && proposalExpired(item)) {
                    realtime.emitAssistantEvent(conversation.propertyId(), "ASSISTANT_PROPOSAL_EXPIRED", Map.of("proposalId", id.toString()));
                }
            }));
        }
    }
    private Presentation markExpired(Presentation item) {
        if (!proposalExpired(item)) return item;
        String key = proposalMetadataKey(item.type());
        Object value = item.metadata().get(key);
        if (!(value instanceof Map<?, ?> raw)) return item;
        Map<String, Object> proposal = new LinkedHashMap<>(); raw.forEach((k, v) -> proposal.put(String.valueOf(k), v)); proposal.put("confirmationState", "EXPIRED");
        Map<String, Object> metadata = new LinkedHashMap<>(item.metadata()); metadata.put(key, proposal);
        return new Presentation(item.type(), item.id(), item.message(), metadata);
    }
    private void markProposalState(Conversation conversation, UUID proposalId, String state) {
        synchronized (conversation.presentations()) {
            for (int index = 0; index < conversation.presentations().size(); index++) {
                Presentation item = conversation.presentations().get(index);
                if (!proposalIdOf(item).filter(proposalId::equals).isPresent()) continue;
                String key = proposalMetadataKey(item.type());
                Object value = item.metadata().get(key);
                if (!(value instanceof Map<?, ?> raw)) continue;
                Map<String, Object> proposal = new LinkedHashMap<>(); raw.forEach((k, v) -> proposal.put(String.valueOf(k), v)); proposal.put("confirmationState", state);
                Map<String, Object> metadata = new LinkedHashMap<>(item.metadata()); metadata.put(key, proposal);
                conversation.presentations().set(index, new Presentation(item.type(), item.id(), item.message(), metadata));
            }
        }
    }
    private String terminalState(String status) {
        if (status == null) return "CONFIRMED";
        if (status.contains("EXPIRED")) return "EXPIRED";
        if (status.contains("CANCEL")) return "CANCELLED";
        if (status.contains("BLOCK") || status.contains("FAIL")) return "EXPIRED";
        return "CONFIRMED";
    }
    private boolean proposalExpired(Presentation item) {
        String key = proposalMetadataKey(item.type());
        if (key == null || !(item.metadata().get(key) instanceof Map<?, ?> raw)) return false;
        Object expiresAt = raw.get("expiresAt");
        try { return expiresAt != null && Instant.parse(String.valueOf(expiresAt)).isBefore(Instant.now()); } catch (RuntimeException ignored) { return false; }
    }
    private Presentation pendingFor(Conversation conversation) { return conversation.presentations().stream().filter(item -> Set.of("DEVICE_ACTION_PROPOSAL", "SCHEDULE_PROPOSAL", "SCHEDULE_UPDATE_PROPOSAL", "SCENE_PROPOSAL", "SCENE_RUN_PROPOSAL", "AUTOMATION_PROPOSAL", "WORKFLOW_PREVIEW").contains(item.type())).filter(item -> proposalIdOf(item).map(id -> activeProposal(id, conversation)).orElse(false)).reduce((first, second) -> second).orElse(null); }
    private boolean activeProposal(UUID id, Conversation conversation) {
        AssistantMutationState state = runtime.scopedWithoutContext(id, conversation.ownerId(), conversation.propertyId()).orElse(null);
        return state != null && Set.of("PROPOSED", "READY_FOR_CONFIRMATION", "PENDING", "RUNNING").contains(state.getStatus()) && state.getExpiresAt().isAfter(Instant.now());
    }
    private Optional<UUID> proposalIdOf(Presentation item) {
        String key = proposalMetadataKey(item.type());
        if (key == null || item.metadata() == null) return Optional.empty();
        Object value = item.metadata().get(key);
        if (!(value instanceof Map<?, ?> map)) return Optional.empty();
        Object id = map.get(item.type().equals("WORKFLOW_PREVIEW") ? "workflowId" : "proposalId");
        try { return id == null ? Optional.empty() : Optional.of(UUID.fromString(String.valueOf(id))); }
        catch (IllegalArgumentException ignored) { return Optional.empty(); }
    }
    private String proposalMetadataKey(String type) {
        return switch (type) {
            case "DEVICE_ACTION_PROPOSAL" -> "deviceProposal";
            case "SCHEDULE_PROPOSAL" -> "scheduleProposal";
            case "SCHEDULE_UPDATE_PROPOSAL" -> "scheduleUpdate";
            case "SCENE_PROPOSAL" -> "sceneProposal";
            case "SCENE_RUN_PROPOSAL" -> "sceneRun";
            case "AUTOMATION_PROPOSAL" -> "automationProposal";
            case "WORKFLOW_PREVIEW" -> "workflow";
            default -> null;
        };
    }
    private Presentation text(String message) { return text(message, Map.of()); }
    private Presentation text(String message, Map<String, Object> metadata) { return new Presentation("TEXT", UUID.randomUUID().toString(), message, metadata); }
    private List<String> safeResultReferences(Object data) {
        if (!(data instanceof List<?> rows)) return List.of();
        List<String> references = new ArrayList<>();
        for (Object row : rows) {
            Map<?, ?> map;
            if (row instanceof Map<?, ?> existing) {
                map = existing;
            } else {
                try {
                    map = mapper.convertValue(row, Map.class);
                } catch (IllegalArgumentException ignored) {
                    continue;
                }
            }
            for (String key : List.of("reference", "deviceReference", "roomReference", "sceneReference", "scheduleReference", "recommendationReference", "name", "displayName")) {
                Object value = map.get(key);
                if (value != null && !String.valueOf(value).isBlank()) {
                    references.add(String.valueOf(value).trim().substring(0, Math.min(160, String.valueOf(value).trim().length())));
                    break;
                }
            }
        }
        return references.stream().distinct().limit(20).toList();
    }
    private String singleCanonicalReadReference(Object data) {
        if (data == null || data instanceof List<?>) return null;
        Map<?, ?> map;
        try { map = data instanceof Map<?, ?> existing ? existing : mapper.convertValue(data, Map.class); }
        catch (IllegalArgumentException ignored) { return null; }
        Object reference = map.get("reference");
        if (!(reference instanceof String value)) return null;
        return value.matches("(?:schedule|scene|automation):[1-9][0-9]*") ? value : null;
    }
    private boolean containsAny(String value, String... needles) { for (String needle : needles) if (value.contains(needle)) return true; return false; }

    public record TurnRequest(@NotBlank String text, Long expectedVersion) {
        public TurnRequest(String text) { this(text, null); }
    }
    public record ProposalRequest(UUID conversationId) { }
    public record MutationResponse(String status, Presentation presentation, ConversationState state) { }
    public record TurnResponse(ConversationState state, Presentation response) { }
    public record ConversationState(UUID conversationId, String propertyId, String propertyName, String languageProfile, List<Presentation> presentations, Presentation pendingProposal, String status, Instant updatedAt, Long version) { }
    public record Presentation(String type, String id, String message, Map<String, Object> metadata) { }
    private AssistantStructuredContext readStructuredContext(String json, Long propertyId) {
        try {
            AssistantStructuredContext value = mapper.readValue(json == null ? "{}" : json, AssistantStructuredContext.class);
            return value == null ? AssistantStructuredContext.empty(propertyId) : value.scopedTo(propertyId);
        } catch (Exception ignored) {
            return AssistantStructuredContext.empty(propertyId);
        }
    }
    private void persistStructuredContext(Conversation conversation) {
        try {
            conversationStates.findById(conversation.conversationId()).ifPresent(state -> {
                try {
                    state.updateSemanticContext(mapper.writeValueAsString(conversation.structuredContext().snapshot()), Instant.now());
                    conversationStates.save(state);
                } catch (Exception ignored) { }
            });
        } catch (RuntimeException ignored) { }
    }
    private record Conversation(UUID conversationId, Long ownerId, Long propertyId, UUID contextId, Instant createdAt,
                                List<Presentation> presentations, ContextHolder structuredContext) { }
    private static final class ContextHolder {
        private AssistantStructuredContext value;
        private ContextHolder(AssistantStructuredContext value) { this.value = value; }
        synchronized AssistantStructuredContext snapshot() { return value; }
        synchronized void update(AssistantStructuredContext next) { if (next != null) value = next; }
    }
    private record ProposalRef(UUID proposalId, String kind, UUID conversationId, Long ownerId, Long propertyId, UUID contextId) { }
}
