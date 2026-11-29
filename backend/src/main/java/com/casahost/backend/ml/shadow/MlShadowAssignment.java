package com.casahost.backend.ml.shadow;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.Instant;

@Entity
@Table(name = "ml_shadow_assignments")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class MlShadowAssignment {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "property_id", nullable = false)
    private Long propertyId;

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

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    private MlShadowAssignmentStatus status;

    @Column(name = "started_at", nullable = false)
    private Instant startedAt;

    @Column(name = "ended_at")
    private Instant endedAt;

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
