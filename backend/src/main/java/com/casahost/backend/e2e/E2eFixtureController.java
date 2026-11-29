package com.casahost.backend.e2e;

import com.casahost.backend.auth.dto.TemporaryCodeResponse;
import com.casahost.backend.auth.service.AuthService;
import com.casahost.backend.execution.service.DeviceSseEmitterService;
import com.casahost.backend.ai.repository.AssistantConversationStateRepository;
import com.casahost.backend.ai.AssistantToolContextService;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.Map;
import java.util.Set;

/**
 * Test-only control plane. It is absent from non-e2e application contexts and
 * every operation additionally requires the per-process access key.
 */
@RestController
@Profile("e2e")
@RequestMapping("/api/dev/e2e")
@RequiredArgsConstructor
public class E2eFixtureController {
    private final E2eFixtureBootstrap fixtures;
    private final E2eOwnerCodeMailbox mailbox;
    private final AuthService authService;
    private final E2eDeviceCommandSimulator commandSimulator;
    private final DeviceSseEmitterService realtime;
    private final AssistantConversationStateRepository assistantConversationStates;
    private final AssistantToolContextService assistantToolContexts;
    private final E2eAssistantMutationGuard assistantMutationGuard;
    private final ObjectMapper objectMapper;

    @Value("${casahost.e2e.access-key:}")
    private String configuredAccessKey;

    @GetMapping("/fixtures")
    public ResponseEntity<E2eFixtureBootstrap.FixtureDescriptor> fixtures(
            @RequestHeader(value = "X-Casahost-E2E-Key", required = false) String accessKey) {
        requireAccess(accessKey);
        return noStore(fixtures.descriptor());
    }

    @PostMapping("/reset")
    public ResponseEntity<E2eFixtureBootstrap.FixtureDescriptor> reset(
            @RequestHeader(value = "X-Casahost-E2E-Key", required = false) String accessKey) {
        requireAccess(accessKey);
        fixtures.resetAndSeed();
        fixtures.resetAssistantResources();
        return noStore(fixtures.descriptor());
    }

    /**
     * Captures the raw code returned by the real AuthService. Verification is
     * still performed by OwnerAuthController and creates the normal HttpOnly
     * WebSession cookie.
     */
    @PostMapping("/auth/temporary-code")
    public ResponseEntity<Map<String, String>> issueTemporaryCode(
            @RequestParam String challengeId,
            @RequestParam(defaultValue = "120") Integer validitySeconds,
            @RequestHeader(value = "X-Casahost-E2E-Key", required = false) String accessKey) {
        requireAccess(accessKey);
        authService.bindTemporaryCodeChallenge(challengeId, fixtures.trustedDeviceId(),
                fixtures.ownerPrincipal(), "e2e-r144-code-bind");
        TemporaryCodeResponse response = authService.generateTemporaryCode(challengeId, validitySeconds,
                fixtures.ownerPrincipal(), "e2e-r144-code-generate");
        mailbox.put(challengeId, response.getCode());
        return noStore(Map.of("status", "DELIVERED"));
    }

    @GetMapping("/auth/temporary-code")
    public ResponseEntity<Map<String, String>> readTemporaryCode(
            @RequestParam String challengeId,
            @RequestHeader(value = "X-Casahost-E2E-Key", required = false) String accessKey) {
        requireAccess(accessKey);
        String code = mailbox.get(challengeId);
        if (code == null) {
            return ResponseEntity.notFound().build();
        }
        return noStore(Map.of("challengeId", challengeId, "code", code));
    }

    @GetMapping("/assistant/commands")
    public ResponseEntity<Map<String, Object>> assistantCommands(
            @RequestHeader(value = "X-Casahost-E2E-Key", required = false) String accessKey) {
        requireAccess(accessKey);
        return noStore(Map.of("count", commandSimulator.count(), "commands", commandSimulator.snapshot()));
    }

    @GetMapping("/assistant/state")
    public ResponseEntity<Map<String, Object>> assistantState(
            @RequestHeader(value = "X-Casahost-E2E-Key", required = false) String accessKey) {
        requireAccess(accessKey);
        var counts = fixtures.assistantResourceCounts();
        return noStore(Map.of("commands", commandSimulator.count(), "schedules", counts.schedules(), "scenes", counts.scenes()));
    }

    /**
     * E2E-only sanitized typed-context probe.  It exposes the persisted
     * AssistantStructuredContext, never provider prompts, responses or
     * reasoning, and is absent from non-e2e profiles.
     */
    @GetMapping("/assistant/conversations/{conversationId}/context")
    public ResponseEntity<Map<String, Object>> assistantContext(
            @PathVariable java.util.UUID conversationId,
            @RequestHeader(value = "X-Casahost-E2E-Key", required = false) String accessKey) {
        requireAccess(accessKey);
        var state = assistantConversationStates.findById(conversationId).orElse(null);
        if (state == null) return ResponseEntity.notFound().build();
        try {
            Object typedContext = objectMapper.readValue(state.getSemanticContextJson() == null ? "{}" : state.getSemanticContextJson(), Object.class);
            AssistantToolContextService.ContextRecord toolContext = null;
            try { toolContext = assistantToolContexts.require(state.getContextId()); } catch (RuntimeException ignored) { }
            Map<String, Object> response = new java.util.LinkedHashMap<>();
            response.put("conversationId", conversationId.toString());
            response.put("ownerId", state.getOwnerId());
            response.put("propertyId", state.getPropertyId());
            response.put("semanticContext", typedContext);
            response.put("toolContextValid", toolContext != null
                    && state.getOwnerId().equals(toolContext.ownerId())
                    && state.getPropertyId().equals(toolContext.propertyId()));
            response.put("toolContextExpiresAt", toolContext == null ? null : toolContext.expiresAt().toString());
            return noStore(response);
        } catch (Exception ignored) {
            return noStore(Map.of("conversationId", conversationId.toString(), "semanticContext", Map.of()));
        }
    }

    /** Per-case E2E containment; never exposed outside the e2e profile. */
    @PostMapping("/assistant/mutation-guard")
    public ResponseEntity<Map<String, Object>> armAssistantMutationGuard(
            @RequestBody MutationGuardRequest request,
            @RequestHeader(value = "X-Casahost-E2E-Key", required = false) String accessKey) {
        requireAccess(accessKey);
        E2eAssistantMutationGuard.Mode mode;
        try { mode = E2eAssistantMutationGuard.Mode.valueOf(request.mode()); }
        catch (RuntimeException invalid) { throw new org.springframework.web.server.ResponseStatusException(
                org.springframework.http.HttpStatus.BAD_REQUEST, "Invalid E2E mutation guard mode"); }
        E2eAssistantMutationGuard.Envelope envelope = new E2eAssistantMutationGuard.Envelope(mode,
                request.conversationId(), request.propertyId(), request.deviceId(), request.deviceReference(),
                request.resourceType(), request.action(), request.capability(), request.riskClass(),
                request.confirmationPolicy(), request.maximumMutations(), request.parametersJson(), request.expiresAt());
        assistantMutationGuard.arm(envelope);
        return noStore(Map.of("armed", true, "mode", mode.name(), "maximumMutations", request.maximumMutations()));
    }

    @GetMapping("/assistant/mutation-guard/{conversationId}")
    public ResponseEntity<Map<String, Object>> assistantMutationGuardStatus(
            @PathVariable java.util.UUID conversationId,
            @RequestHeader(value = "X-Casahost-E2E-Key", required = false) String accessKey) {
        requireAccess(accessKey);
        var status = assistantMutationGuard.status(conversationId);
        return noStore(Map.of("allowed", status.allowed(), "outcome", status.outcome(),
                "canonicalExecutions", status.canonicalExecutions(),
                "semanticMatch", status.semanticMatch() == null ? "NONE" : status.semanticMatch()));
    }

    @DeleteMapping("/assistant/mutation-guard/{conversationId}")
    public ResponseEntity<Map<String, String>> disarmAssistantMutationGuard(
            @PathVariable java.util.UUID conversationId,
            @RequestHeader(value = "X-Casahost-E2E-Key", required = false) String accessKey) {
        requireAccess(accessKey);
        assistantMutationGuard.disarm(conversationId);
        return noStore(Map.of("status", "DISARMED"));
    }

    @PostMapping("/assistant/commands/reset")
    public ResponseEntity<Map<String, String>> resetAssistantCommands(
            @RequestHeader(value = "X-Casahost-E2E-Key", required = false) String accessKey) {
        requireAccess(accessKey);
        commandSimulator.reset();
        return noStore(Map.of("status", "RESET"));
    }

    /** Test-only event injector used to prove the production SSE path and
     * property scoping. It accepts only the bounded Owner-safe assistant
     * event vocabulary; no raw tool traces are exposed. */
    @PostMapping("/assistant/events/{propertyId}")
    public ResponseEntity<Map<String, String>> emitAssistantEvent(
            @PathVariable Long propertyId,
            @RequestParam(defaultValue = "ASSISTANT_PROPOSAL_UPDATED") String type,
            @RequestBody(required = false) Map<String, Object> payload,
            @RequestHeader(value = "X-Casahost-E2E-Key", required = false) String accessKey) {
        requireAccess(accessKey);
        if (!Set.of("ASSISTANT_TURN_COMPLETED", "ASSISTANT_PROPOSAL_UPDATED", "ASSISTANT_PROPOSAL_EXPIRED",
                "ASSISTANT_WORKFLOW_PROGRESS", "ASSISTANT_WORKFLOW_COMPLETED", "INTELLIGENCE_UPDATED").contains(type)) {
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.UNPROCESSABLE_ENTITY, "Unsupported assistant event");
        }
        realtime.emitAssistantEvent(propertyId, type, payload == null ? Map.of() : payload);
        return noStore(Map.of("status", "EMITTED"));
    }

    @PostMapping("/recommendations/{propertyId}/emit")
    public ResponseEntity<Map<String, String>> emitRecommendation(
            @PathVariable Long propertyId,
            @RequestParam Long recommendationId,
            @RequestHeader(value = "X-Casahost-E2E-Key", required = false) String accessKey) {
        requireAccess(accessKey);
        fixtures.emitRecommendationEvent(propertyId, recommendationId);
        return noStore(Map.of("status", "EMITTED"));
    }

    private void requireAccess(String supplied) {
        if (configuredAccessKey == null || configuredAccessKey.isBlank() || supplied == null
                || !MessageDigest.isEqual(configuredAccessKey.getBytes(StandardCharsets.UTF_8),
                supplied.getBytes(StandardCharsets.UTF_8))) {
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.NOT_FOUND, "Not found");
        }
    }

    private <T> ResponseEntity<T> noStore(T body) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(body);
    }

    public record MutationGuardRequest(String mode, java.util.UUID conversationId, Long propertyId,
                                       Long deviceId, String deviceReference, String resourceType,
                                       String action, String capability, String riskClass,
                                       String confirmationPolicy, int maximumMutations,
                                       String parametersJson, java.time.Instant expiresAt) { }
}
