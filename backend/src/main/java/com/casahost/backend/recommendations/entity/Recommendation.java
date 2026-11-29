package com.casahost.backend.recommendations.entity;

import com.casahost.backend.properties.entity.Property;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.Instant;

@Entity
@Table(name = "recommendations")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class Recommendation {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "property_id", nullable = false)
    private Property property;

    @Column(name = "recommendation_key", nullable = false, length = 128)
    private String recommendationKey;

    @Enumerated(EnumType.STRING)
    @Column(name = "recommendation_type", nullable = false, length = 40)
    private RecommendationType recommendationType;

    @Column(name = "source_type", nullable = false, length = 80)
    private String sourceType;
    @Column(name = "source_model_family", nullable = false, length = 100)
    private String sourceModelFamily;
    @Column(name = "source_model_version", nullable = false, length = 120)
    private String sourceModelVersion;
    @Column(name = "source_feature_version", length = 120)
    private String sourceFeatureVersion;
    @Column(name = "source_decision_policy_version", length = 120)
    private String sourceDecisionPolicyVersion;

    @Column(name = "device_id")
    private Long deviceId;
    @Column(name = "room_id")
    private Long roomId;
    @Column(length = 80)
    private String capability;
    @Column(name = "normalized_action", length = 80)
    private String normalizedAction;
    @Column(name = "normalized_value", length = 255)
    private String normalizedValue;
    @Column(name = "suggested_local_time", length = 32)
    private String suggestedLocalTime;
    @Column(name = "title_key", nullable = false, length = 120)
    private String titleKey;
    @Column(name = "structured_explanation", nullable = false, columnDefinition = "TEXT")
    private String structuredExplanation;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private RecommendationStatus status;

    @Column(name = "generated_at", nullable = false)
    private Instant generatedAt;
    @Column(name = "expires_at")
    private Instant expiresAt;
    @Column(name = "presented_at")
    private Instant presentedAt;
    @Column(name = "accepted_at")
    private Instant acceptedAt;
    @Column(name = "dismissed_at")
    private Instant dismissedAt;
    @Column(name = "ignored_at")
    private Instant ignoredAt;
    @Column(name = "schedule_id")
    private Long scheduleId;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;
    @UpdateTimestamp
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
    @Version
    @Column(nullable = false)
    @Builder.Default
    private Long version = 0L;
}
