package com.casahost.backend.ai.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

import java.time.Instant;
import java.util.UUID;

/**
 * Durable, opaque assistant authorization context.  This record contains no
 * prompt text or provider data; it is only the short-lived owner/property
 * binding used to re-authorize assistant operations after a restart.
 */
@Entity
@Table(name = "assistant_context_state")
public class AssistantContextState {
    @Id
    private UUID id;

    @Column(name = "owner_id", nullable = false)
    private Long ownerId;

    @Column(name = "property_id", nullable = false)
    private Long propertyId;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    @Column(name = "correlation_id", length = 128)
    private String correlationId;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @Version
    @Column(name = "version", nullable = false)
    private Long version;

    protected AssistantContextState() { }

    public AssistantContextState(UUID id, Long ownerId, Long propertyId, Instant expiresAt,
                                 String correlationId, Instant createdAt, Instant updatedAt) {
        this.id = id;
        this.ownerId = ownerId;
        this.propertyId = propertyId;
        this.expiresAt = expiresAt;
        this.correlationId = correlationId;
        this.createdAt = createdAt;
        this.updatedAt = updatedAt;
    }

    public UUID getId() { return id; }
    public Long getOwnerId() { return ownerId; }
    public Long getPropertyId() { return propertyId; }
    public Instant getExpiresAt() { return expiresAt; }
    public String getCorrelationId() { return correlationId; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public Long getVersion() { return version; }

    public void touch(Instant now) { this.updatedAt = now; }
}
