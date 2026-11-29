package com.casahost.backend.ai;

import com.casahost.backend.ai.entity.AssistantMutationState;
import com.casahost.backend.ai.repository.AssistantMutationStateRepository;
import com.casahost.backend.common.exception.CustomException;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Single Spring-owned persistence boundary for security-critical assistant
 * proposals and workflow execution envelopes.  The payload is serialized
 * only from a known DTO class supplied by the caller; arbitrary model output
 * is never accepted by this service.
 */
@Service
public class AssistantRuntimeStateService {
    private final AssistantMutationStateRepository repository;
    private final ObjectMapper mapper;
    private final AssistantRuntimeMetrics metrics;

    public AssistantRuntimeStateService(AssistantMutationStateRepository repository, ObjectMapper mapper, AssistantRuntimeMetrics metrics) {
        this.repository = repository; this.mapper = mapper; this.metrics = metrics;
    }

    @Transactional
    public <T> AssistantMutationState put(String kind, UUID id, Long ownerId, Long propertyId,
                                          UUID contextId, UUID conversationId, String status,
                                          Instant expiresAt, String idempotencyKey, T payload) {
        try {
            Instant now = Instant.now();
            String payloadJson = mapper.writeValueAsString(payload);
            if (payloadJson.length() > 64_000) throw new CustomException("Assistant state exceeds the bounded payload limit", HttpStatus.UNPROCESSABLE_ENTITY, "ASSISTANT_STATE_TOO_LARGE");
            AssistantMutationState state = new AssistantMutationState(id, kind, ownerId, propertyId,
                    contextId, conversationId, status, expiresAt, idempotencyKey,
                    payloadJson, now, now);
            AssistantMutationState saved = repository.save(state); metrics.stored(kind); return saved;
        } catch (JsonProcessingException ex) {
            throw new CustomException("Assistant state could not be stored", HttpStatus.INTERNAL_SERVER_ERROR, "ASSISTANT_STATE_STORE_FAILED");
        }
    }

    @Transactional(readOnly = true)
    public Optional<AssistantMutationState> scoped(UUID id, Long ownerId, Long propertyId, UUID contextId) {
        Optional<AssistantMutationState> state = repository.findScoped(id, ownerId, propertyId, contextId); state.ifPresent(value -> metrics.loaded(value.getKind())); return state;
    }

    @Transactional(readOnly = true)
    public Optional<AssistantMutationState> scopedWithoutContext(UUID id, Long ownerId, Long propertyId) {
        return repository.findScopedWithoutContext(id, ownerId, propertyId);
    }

    @Transactional(readOnly = true)
    public Optional<AssistantMutationState> latestConversation(UUID conversationId, Long ownerId, Long propertyId) {
        return repository.findTopByConversationIdAndOwnerIdAndPropertyIdOrderByCreatedAtDesc(conversationId, ownerId, propertyId);
    }

    /** Bounded owner/property/context lookup used to prevent child proposals
     * from escaping their plan-level confirmation boundary. */
    @Transactional(readOnly = true)
    public List<AssistantMutationState> recentScopedPlans(String kind, Long ownerId, Long propertyId, UUID contextId) {
        return repository.findTop100ByKindAndOwnerIdAndPropertyIdAndContextIdOrderByCreatedAtDesc(
                kind, ownerId, propertyId, contextId);
    }

    @Transactional
    public AssistantMutationState requireForUpdate(UUID id, Long ownerId, Long propertyId, UUID contextId) {
        AssistantMutationState state = repository.findByIdForUpdate(id).orElseThrow(this::notFound);
        if (!java.util.Objects.equals(state.getOwnerId(), ownerId)
                || !java.util.Objects.equals(state.getPropertyId(), propertyId)
                || !java.util.Objects.equals(state.getContextId(), contextId)) {
            throw notFound();
        }
        metrics.loaded(state.getKind()); return state;
    }

    public <T> T readPayload(AssistantMutationState state, Class<T> type) {
        try { return mapper.readValue(state.getPayloadJson(), type); }
        catch (JsonProcessingException ex) { throw corrupt(); }
    }

    public <T> T readResult(AssistantMutationState state, Class<T> type) {
        if (state.getResultJson() == null) return null;
        try { return mapper.readValue(state.getResultJson(), type); }
        catch (JsonProcessingException ex) { throw corrupt(); }
    }

    public void update(AssistantMutationState state, String status, Object result) {
        try {
            String resultJson = result == null ? null : mapper.writeValueAsString(result);
            if (resultJson != null && resultJson.length() > 64_000) throw new CustomException("Assistant result exceeds the bounded payload limit", HttpStatus.UNPROCESSABLE_ENTITY, "ASSISTANT_STATE_TOO_LARGE");
            state.updateStatus(status, resultJson, Instant.now());
            repository.save(state);
        } catch (JsonProcessingException ex) {
            throw new CustomException("Assistant state could not be updated", HttpStatus.INTERNAL_SERVER_ERROR, "ASSISTANT_STATE_UPDATE_FAILED");
        }
    }

    public void replacePayload(AssistantMutationState state, Object payload) {
        try {
            String payloadJson = mapper.writeValueAsString(payload);
            if (payloadJson.length() > 64_000) throw new CustomException("Assistant state exceeds the bounded payload limit", HttpStatus.UNPROCESSABLE_ENTITY, "ASSISTANT_STATE_TOO_LARGE");
            state.replacePayload(payloadJson, Instant.now());
            repository.save(state);
        } catch (JsonProcessingException ex) {
            throw new CustomException("Assistant state could not be updated", HttpStatus.INTERNAL_SERVER_ERROR, "ASSISTANT_STATE_UPDATE_FAILED");
        }
    }

    public void replacePayloadAndStatus(AssistantMutationState state, Object payload, String status) {
        try {
            String payloadJson = mapper.writeValueAsString(payload);
            if (payloadJson.length() > 64_000) throw new CustomException("Assistant state exceeds the bounded payload limit", HttpStatus.UNPROCESSABLE_ENTITY, "ASSISTANT_STATE_TOO_LARGE");
            state.replacePayload(payloadJson, Instant.now());
            state.updateStatus(status, null, Instant.now());
            repository.save(state);
        } catch (JsonProcessingException ex) {
            throw new CustomException("Assistant state could not be updated", HttpStatus.INTERNAL_SERVER_ERROR, "ASSISTANT_STATE_UPDATE_FAILED");
        }
    }

    @Transactional
    public long cleanup(Instant now, int batchSize) {
        List<AssistantMutationState> expired = repository.findTop500ByExpiresAtBeforeOrderByExpiresAtAsc(now);
        int limit = Math.max(1, Math.min(batchSize, 500));
        long removed = 0;
        for (AssistantMutationState state : expired.stream().limit(limit).toList()) {
            if (!List.of("COMPLETED", "FAILED", "CANCELLED", "EXPIRED", "PARTIALLY_COMPLETED", "TERMINATED").contains(state.getStatus())) {
                state.updateStatus("EXPIRED", null, now);
                repository.save(state);
            } else {
                repository.deleteById(state.getId());
                removed++;
            }
        }
        if (removed > 0) metrics.cleaned(); return removed;
    }

    private CustomException notFound() { return new CustomException("Assistant proposal not found", HttpStatus.NOT_FOUND, "ASSISTANT_STATE_NOT_FOUND"); }
    private CustomException corrupt() { return new CustomException("Assistant state is invalid", HttpStatus.SERVICE_UNAVAILABLE, "ASSISTANT_STATE_CORRUPT"); }
}
