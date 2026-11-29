package com.casahost.backend.rules.entity;

import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.scenes.entity.SceneExecution;
import com.casahost.backend.ml.data.DataEnvironment;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.Instant;

/** Durable Rule execution record shared by the evaluator and history layer. */
@Entity
@Table(name = "rule_executions")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class RuleExecution {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "rule_id", nullable = false)
    private Rule rule;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "property_id", nullable = false)
    private Property property;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "scene_execution_id")
    private SceneExecution sceneExecution;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    @Builder.Default
    private RuleExecutionStatus status = RuleExecutionStatus.CLAIMED;

    @Column(name = "triggered_at", nullable = false)
    @Builder.Default
    private Instant triggeredAt = Instant.now();

    @Column(name = "trigger_event_type", length = 40)
    private String triggerEventType;

    @Column(name = "safe_trigger_snapshot", columnDefinition = "TEXT")
    private String safeTriggerSnapshot;

    @Column(name = "idempotency_key", length = 180)
    private String idempotencyKey;

    @Column(name = "trigger_sequence")
    private Long triggerSequence;

    @Column(name = "causal_chain_id", length = 128)
    private String causalChainId;

    @Column(name = "automation_depth")
    private Integer automationDepth;

    @Column(name = "parent_rule_execution_id")
    private Long parentRuleExecutionId;

    @Column(name = "claimed_at")
    private Instant claimedAt;

    @Column(name = "claim_owner", length = 120)
    private String claimOwner;

    @Column(name = "claim_expires_at")
    private Instant claimExpiresAt;

    private Instant startedAt;
    private Instant completedAt;

    @Column(length = 50)
    private String failureCode;

    @Column(length = 500)
    private String failureMessage;

    @Enumerated(EnumType.STRING)
    @Column(name = "data_environment", nullable = false, length = 20)
    @Builder.Default
    private DataEnvironment dataEnvironment = DataEnvironment.UNKNOWN;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
}
