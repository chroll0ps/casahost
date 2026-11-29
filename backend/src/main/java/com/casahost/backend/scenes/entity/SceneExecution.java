package com.casahost.backend.scenes.entity;

import com.casahost.backend.automation.AutomationOriginType;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.ml.data.DataEnvironment;
import com.casahost.backend.users.entity.User;
import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "scene_executions")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class SceneExecution {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "scene_id", nullable = false)
    private Scene scene;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "property_id", nullable = false)
    private Property property;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "requested_by_user_id", nullable = false)
    private User requestedBy;

    @Column(name = "idempotency_key", length = 128)
    private String idempotencyKey;

    @Column(nullable = false, length = 30)
    @Builder.Default
    private String status = "PENDING";

    @Column(name = "requested_at", nullable = false)
    @Builder.Default
    private Instant requestedAt = Instant.now();

    private Instant startedAt;
    private Instant completedAt;

    @Column(length = 50)
    private String failureCode;

    @Column(length = 500)
    private String failureMessage;

    @Column(name = "created_at", nullable = false)
    @Builder.Default
    private Instant createdAt = Instant.now();

    @Column(name = "updated_at", nullable = false)
    @Builder.Default
    private Instant updatedAt = Instant.now();

    /** Server-generated execution provenance. Null is retained for pre-V18 history. */
    @Enumerated(EnumType.STRING)
    @Column(name = "origin_type", length = 20)
    private AutomationOriginType originType;

    @Column(name = "causal_chain_id", length = 128)
    private String causalChainId;

    @Column(name = "automation_depth")
    private Integer automationDepth;

    @Column(name = "origin_schedule_run_id")
    private Long originScheduleRunId;

    @Column(name = "origin_rule_execution_id")
    private Long originRuleExecutionId;

    @Enumerated(EnumType.STRING)
    @Column(name = "data_environment", nullable = false, length = 20)
    @Builder.Default
    private DataEnvironment dataEnvironment = DataEnvironment.UNKNOWN;

    @OneToMany(mappedBy = "sceneExecution", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("executionOrder ASC")
    @Builder.Default
    private List<SceneExecutionAction> actions = new ArrayList<>();
}
