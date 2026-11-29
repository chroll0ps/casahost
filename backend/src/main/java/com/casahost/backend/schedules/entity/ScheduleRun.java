package com.casahost.backend.schedules.entity;

import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.scenes.entity.SceneExecution;
import com.casahost.backend.ml.data.DataEnvironment;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.Instant;

/**
 * Durable B2 run history foundation. B1 does not create or update run rows.
 */
@Entity
@Table(name = "schedule_runs",
        uniqueConstraints = {
                @UniqueConstraint(name = "uk_schedule_run_occurrence", columnNames = {"schedule_id", "planned_at"}),
                @UniqueConstraint(name = "uk_schedule_run_idempotency", columnNames = {"idempotency_key"})
        })
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ScheduleRun {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "schedule_id", nullable = false)
    private Schedule schedule;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "property_id", nullable = false)
    private Property property;

    @Column(name = "planned_at", nullable = false)
    private Instant plannedAt;

    @Column(name = "claimed_at")
    private Instant claimedAt;

    @Column(name = "claim_owner", length = 120)
    private String claimOwner;

    @Column(name = "claim_expires_at")
    private Instant claimExpiresAt;

    private Instant startedAt;
    private Instant completedAt;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    @Builder.Default
    private ScheduleRunStatus status = ScheduleRunStatus.PENDING;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "scene_execution_id")
    private SceneExecution sceneExecution;

    @Column(name = "idempotency_key", length = 180)
    private String idempotencyKey;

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
