package com.casahost.backend.ai.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

import java.time.Instant;
import java.util.UUID;

/** Bounded conversation binding used for cross-process turn serialization. */
@Entity
@Table(name = "assistant_conversation_state", indexes = {
        @Index(name = "idx_assistant_conversation_scope", columnList = "owner_id,property_id")
})
public class AssistantConversationState {
    @Id
    private UUID id;
    @Column(name = "owner_id", nullable = false)
    private Long ownerId;
    @Column(name = "property_id", nullable = false)
    private Long propertyId;
    @Column(name = "context_id", nullable = false)
    private UUID contextId;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
    /** Bounded typed context only; raw prompts and provider output are never persisted. */
    @Column(name = "semantic_context_json", nullable = false, columnDefinition = "TEXT")
    private String semanticContextJson = "{}";
    @Version
    @Column(nullable = false)
    private Long version;

    protected AssistantConversationState() { }
    public AssistantConversationState(UUID id, Long ownerId, Long propertyId, UUID contextId, Instant createdAt, Instant updatedAt) {
        this.id = id; this.ownerId = ownerId; this.propertyId = propertyId; this.contextId = contextId; this.createdAt = createdAt; this.updatedAt = updatedAt;
    }
    public UUID getId() { return id; }
    public Long getOwnerId() { return ownerId; }
    public Long getPropertyId() { return propertyId; }
    public UUID getContextId() { return contextId; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public String getSemanticContextJson() { return semanticContextJson == null ? "{}" : semanticContextJson; }
    public void updateSemanticContext(String value, Instant now) {
        this.semanticContextJson = value == null || value.isBlank() ? "{}" : value;
        this.updatedAt = now;
    }
    public Long getVersion() { return version; }
    public void touch(Instant now) { this.updatedAt = now; }
}
