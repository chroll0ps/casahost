package com.casahost.backend.ai;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.ai.entity.AssistantContextState;
import com.casahost.backend.ai.repository.AssistantContextStateRepository;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.UUID;

/**
 * Short-lived, opaque authorization context.  Contexts are deliberately
 * Persisted as a short-lived opaque owner/property binding.  This allows a
 * valid pending proposal to be reloaded after a restart while remaining
 * fail-closed when the context expires or ownership changes.
 */
@Service
public class AssistantToolContextService {
    private final OwnerPropertyAccessService accessService;
    private final AssistantToolSecurityProperties properties;
    private final AssistantContextStateRepository repository;

    public AssistantToolContextService(OwnerPropertyAccessService accessService,
                                       AssistantToolSecurityProperties properties,
                                       AssistantContextStateRepository repository) {
        this.accessService = accessService;
        this.properties = properties;
        this.repository = repository;
    }

    public AssistantToolDtos.ContextResponse mint(Long ownerId, Long propertyId, String correlationId) {
        accessService.getAuthorizedPropertyForOwner(ownerId, propertyId);
        Instant now = Instant.now();
        Instant expiresAt = now.plusSeconds(properties.contextTtlSeconds());
        UUID id = UUID.randomUUID();
        String safeCorrelation = correlationId == null ? null : correlationId.substring(0, Math.min(64, correlationId.length()));
        repository.save(new AssistantContextState(id, ownerId, propertyId, expiresAt, safeCorrelation, now, now));
        return new AssistantToolDtos.ContextResponse(id, expiresAt, "READ_ONLY", "r15.2");
    }

    public ContextRecord require(UUID contextId) {
        if (contextId == null) throw expired();
        AssistantContextState value = repository.findById(contextId).orElse(null);
        if (value == null || value.getExpiresAt().isBefore(Instant.now())) {
            if (value != null) repository.deleteById(contextId);
            throw expired();
        }
        return new ContextRecord(value.getId(), value.getOwnerId(), value.getPropertyId(), value.getExpiresAt(), value.getCorrelationId());
    }

    public void revoke(UUID contextId) { if (contextId != null) repository.deleteById(contextId); }

    /** Fail-closed invalidation hook for logout, identity switch and revocation flows. */
    public void revokeForOwner(Long ownerId) {
        if (ownerId != null) repository.deleteByOwnerId(ownerId);
    }

    private CustomException expired() {
        return new CustomException("Assistant context expired", HttpStatus.UNAUTHORIZED, "ASSISTANT_CONTEXT_EXPIRED");
    }

    public record ContextRecord(UUID contextId, Long ownerId, Long propertyId, Instant expiresAt, String correlationId) { }
}
