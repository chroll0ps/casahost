package com.casahost.backend.ai.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

import java.time.Instant;
import java.util.UUID;

/**
 * Durable typed-envelope storage for validated assistant proposals and
 * workflow execution state.  payload_json/result_json contain only the
 * versioned DTOs named by kind; raw prompts and model reasoning are never
 * persisted.
 */
@Entity
@Table(name = "assistant_mutation_state", indexes = {
        @Index(name = "idx_assistant_mutation_expiry", columnList = "expires_at"),
        @Index(name = "idx_assistant_mutation_scope", columnList = "owner_id,property_id,conversation_id"),
        @Index(name = "idx_assistant_mutation_idempotency", columnList = "idempotency_key", unique = true)
})
public class AssistantMutationState {
    @Id
    private UUID id;

    @Column(nullable = false, length = 32)
    private String kind;

    @Column(name = "owner_id", nullable = false)
    private Long ownerId;

    @Column(name = "property_id", nullable = false)
    private Long propertyId;

    @Column(name = "context_id", nullable = false)
    private UUID contextId;

    @Column(name = "conversation_id", nullable = false)
    private UUID conversationId;

    @Column(nullable = false, length = 48)
    private String status;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    @Column(name = "idempotency_key", nullable = false, length = 160)
    private String idempotencyKey;

    @Column(name = "payload_json", nullable = false, columnDefinition = "text")
    private String payloadJson;

    @Column(name = "result_json", columnDefinition = "text")
    private String resultJson;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @Version
    @Column(name = "version", nullable = false)
    private Long version;

    protected AssistantMutationState() { }

    public AssistantMutationState(UUID id, String kind, Long ownerId, Long propertyId,
                                  UUID contextId, UUID conversationId, String status,
                                  Instant expiresAt, String idempotencyKey, String payloadJson,
                                  Instant createdAt, Instant updatedAt) {
        this.id = id;
        this.kind = kind;
        this.ownerId = ownerId;
        this.propertyId = propertyId;
        this.contextId = contextId;
        this.conversationId = conversationId;
        this.status = status;
        this.expiresAt = expiresAt;
        this.idempotencyKey = idempotencyKey;
        this.payloadJson = payloadJson;
        this.createdAt = createdAt;
        this.updatedAt = updatedAt;
    }

    public UUID getId() { return id; }
    public String getKind() { return kind; }
    public Long getOwnerId() { return ownerId; }
    public Long getPropertyId() { return propertyId; }
    public UUID getContextId() { return contextId; }
    public UUID getConversationId() { return conversationId; }
    public String getStatus() { return status; }
    public Instant getExpiresAt() { return expiresAt; }
    public String getIdempotencyKey() { return idempotencyKey; }
    public String getPayloadJson() { return payloadJson; }
    public String getResultJson() { return resultJson; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public Long getVersion() { return version; }

    public void updateStatus(String status, String resultJson, Instant now) {
        this.status = status;
        this.resultJson = resultJson;
        this.updatedAt = now;
    }

    public void replacePayload(String payloadJson, Instant now) {
        this.payloadJson = payloadJson;
        this.updatedAt = now;
    }
}
