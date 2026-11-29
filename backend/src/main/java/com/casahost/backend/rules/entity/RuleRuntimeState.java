package com.casahost.backend.rules.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.Instant;

@Entity
@Table(name = "rule_runtime_states")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class RuleRuntimeState {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @OneToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "rule_id", nullable = false, unique = true)
    private Rule rule;

    @Enumerated(EnumType.STRING)
    @Column(name = "condition_state", nullable = false, length = 10)
    @Builder.Default
    private RuleConditionState conditionState = RuleConditionState.UNKNOWN;

    @Column(name = "last_observed_value", length = 100)
    private String lastObservedValue;

    @Column(name = "last_evaluated_at")
    private Instant lastEvaluatedAt;

    @Column(name = "last_triggered_at")
    private Instant lastTriggeredAt;

    @Column(name = "trigger_sequence", nullable = false)
    @Builder.Default
    private Long triggerSequence = 0L;

    @Column(name = "configuration_version", nullable = false)
    @Builder.Default
    private Long configurationVersion = 0L;

    /** Last committed device-state revision consumed by a state Rule. */
    @Column(name = "last_processed_state_revision", nullable = false)
    @Builder.Default
    private Long lastProcessedStateRevision = 0L;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
}
