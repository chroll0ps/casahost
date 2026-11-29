package com.casahost.backend.ml.data.entity;

import com.casahost.backend.automation.AutomationOriginType;
import com.casahost.backend.ml.data.DataEnvironment;
import com.casahost.backend.ml.data.PhysicalSource;
import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;

/** Append-only authoritative state-transition observation for future extraction. */
@Entity
@Table(name = "device_state_history", indexes = {
        @Index(name = "idx_state_history_property_observed", columnList = "property_id,observed_at"),
        @Index(name = "idx_state_history_device_observed", columnList = "controllable_device_id,observed_at")
}, uniqueConstraints = {
        @UniqueConstraint(name = "uk_state_history_device_revision", columnNames = {"controllable_device_id", "state_revision"})
})
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class DeviceStateHistory {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "property_id", nullable = false)
    private Long propertyId;

    @Column(name = "room_id")
    private Long roomId;

    @Column(name = "controllable_device_id", nullable = false)
    private Long controllableDeviceId;

    @Column(name = "device_key", nullable = false, length = 100)
    private String deviceKey;

    @Column(name = "state_json", nullable = false, length = 2000)
    private String stateJson;

    @Column(name = "observed_at", nullable = false)
    private Instant observedAt;

    @Column(name = "received_at", nullable = false)
    private Instant receivedAt;

    @Column(name = "state_revision", nullable = false)
    private Long stateRevision;

    @Column(name = "request_id", length = 64)
    private String requestId;

    @Column(name = "device_command_id")
    private Long deviceCommandId;

    @Column(name = "scene_execution_id")
    private Long sceneExecutionId;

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

    @Enumerated(EnumType.STRING)
    @Column(name = "physical_source", nullable = false, length = 24)
    @Builder.Default
    private PhysicalSource physicalSource = PhysicalSource.UNKNOWN;

    @Column(name = "state_fingerprint", nullable = false, length = 64)
    private String stateFingerprint;
}
