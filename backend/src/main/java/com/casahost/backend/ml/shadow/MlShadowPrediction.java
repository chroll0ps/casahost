package com.casahost.backend.ml.shadow;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.Instant;

@Entity
@Table(name = "ml_shadow_predictions")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class MlShadowPrediction {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "assignment_id", nullable = false)
    private Long assignmentId;

    @Column(name = "property_id", nullable = false)
    private Long propertyId;

    @Column(name = "prediction_request_id", nullable = false, unique = true, length = 128)
    private String predictionRequestId;

    @Column(name = "correlation_id", length = 128)
    private String correlationId;

    @Column(name = "observation_cutoff_utc", nullable = false)
    private Instant observationCutoffUtc;

    @Column(name = "model_family", nullable = false, length = 100)
    private String modelFamily;

    @Column(name = "model_component", nullable = false, length = 80)
    private String modelComponent;

    @Column(name = "model_version", nullable = false, length = 120)
    private String modelVersion;

    @Column(name = "feature_version", length = 120)
    private String featureVersion;

    @Column(name = "taxonomy_version", length = 120)
    private String taxonomyVersion;

    @Column(name = "decision_policy_version", length = 120)
    private String decisionPolicyVersion;

    @Column(name = "predicted_device_id_pseudo", length = 160)
    private String predictedDeviceIdPseudo;

    @Column(name = "predicted_device_type", length = 80)
    private String predictedDeviceType;

    @Column(name = "predicted_capability", length = 80)
    private String predictedCapability;

    @Column(name = "predicted_action", length = 80)
    private String predictedAction;

    @Column(name = "predicted_value", length = 255)
    private String predictedValue;

    @Column(name = "top1_score")
    private Double top1Score;

    @Enumerated(EnumType.STRING)
    @Column(name = "prediction_decision", nullable = false, length = 20)
    private MlShadowPredictionDecision predictionDecision;

    @Column(name = "abstention_reason", length = 120)
    private String abstentionReason;

    @Column(name = "confidence_threshold", nullable = false)
    private Double confidenceThreshold;

    @Column(name = "supported_action_domain", nullable = false, length = 120)
    private String supportedActionDomain;

    @Column(name = "expected_minutes_until_action")
    private Double expectedMinutesUntilAction;

    @Column(name = "timing_source", length = 80)
    private String timingSource;

    @Column(name = "generated_at", nullable = false)
    private Instant generatedAt;

    @Enumerated(EnumType.STRING)
    @Column(name = "reconciliation_status", nullable = false, length = 40)
    private MlShadowReconciliationStatus reconciliationStatus;

    @Column(name = "reconciled_at")
    private Instant reconciledAt;

    @Column(name = "actual_device_id_pseudo", length = 160)
    private String actualDeviceIdPseudo;

    @Column(name = "actual_device_type", length = 80)
    private String actualDeviceType;

    @Column(name = "actual_capability", length = 80)
    private String actualCapability;

    @Column(name = "actual_action", length = 80)
    private String actualAction;

    @Column(name = "actual_value", length = 255)
    private String actualValue;

    @Column(name = "actual_observed_at")
    private Instant actualObservedAt;

    @Column(name = "timing_absolute_error_minutes")
    private Double timingAbsoluteErrorMinutes;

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
