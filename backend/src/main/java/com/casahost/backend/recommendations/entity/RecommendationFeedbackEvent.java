package com.casahost.backend.recommendations.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.AccessLevel;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import org.hibernate.annotations.CreationTimestamp;

import java.time.Instant;

/**
 * Append-only audit fact. There are intentionally no public mutators; lifecycle
 * transitions are represented by new rows rather than edits to old facts.
 */
@Entity
@Table(
        name = "recommendation_feedback_events",
        uniqueConstraints = @UniqueConstraint(name = "uk_recommendation_feedback_event",
                columnNames = {"recommendation_id", "event_type"}),
        indexes = {
                @Index(name = "idx_recommendation_feedback_property_occurred", columnList = "property_id, occurred_at"),
                @Index(name = "idx_recommendation_feedback_recommendation", columnList = "recommendation_id, occurred_at"),
                @Index(name = "idx_recommendation_feedback_type_occurred", columnList = "event_type, occurred_at"),
                @Index(name = "idx_recommendation_feedback_model_version",
                        columnList = "property_id, source_model_family, source_model_version, occurred_at")
        }
)
@Getter
@Builder
@NoArgsConstructor(access = AccessLevel.PROTECTED)
@AllArgsConstructor(access = AccessLevel.PRIVATE)
public class RecommendationFeedbackEvent {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "recommendation_id", nullable = false, updatable = false)
    private Long recommendationId;

    @Column(name = "property_id", nullable = false, updatable = false)
    private Long propertyId;

    @Enumerated(EnumType.STRING)
    @Column(name = "event_type", nullable = false, length = 20, updatable = false)
    private RecommendationFeedbackEventType eventType;

    @Column(name = "occurred_at", nullable = false, updatable = false)
    private Instant occurredAt;

    @Enumerated(EnumType.STRING)
    @Column(name = "recommendation_type", nullable = false, length = 40, updatable = false)
    private RecommendationType recommendationType;

    @Column(name = "semantic_fingerprint", nullable = false, length = 128, updatable = false)
    private String semanticFingerprint;

    @Column(name = "source_model_family", nullable = false, length = 100, updatable = false)
    private String sourceModelFamily;

    @Column(name = "source_model_version", nullable = false, length = 120, updatable = false)
    private String sourceModelVersion;

    @Column(name = "source_feature_version", length = 120, updatable = false)
    private String sourceFeatureVersion;

    @Column(name = "source_decision_policy_version", length = 120, updatable = false)
    private String sourceDecisionPolicyVersion;

    @Column(name = "presentation_context_version", length = 120, updatable = false)
    private String presentationContextVersion;

    @Column(name = "correlation_id", length = 128, updatable = false)
    private String correlationId;

    @Column(name = "data_environment", nullable = false, length = 20, updatable = false)
    @Builder.Default
    private String dataEnvironment = "UNKNOWN";

    @Column(name = "validation_mode", nullable = false, length = 40, updatable = false)
    @Builder.Default
    private String validationMode = "LIVE";

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;
}
