package com.casahost.backend.execution.entity;

import com.casahost.backend.scenes.entity.SceneExecution;
import com.casahost.backend.ml.data.DataEnvironment;
import com.casahost.backend.ml.data.PhysicalSource;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.Instant;

@Entity
@Table(name = "device_commands")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class DeviceCommand {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "request_id", nullable = false, unique = true, length = 64)
    private String requestId;

    @Column(name = "controllable_device_id", nullable = false)
    private Long controllableDeviceId;

    @Column(name = "controller_node_id", nullable = false)
    private Long controllerNodeId;

    @Column(name = "requested_by_user_id", nullable = false)
    private Long requestedByUserId;

    @Column(name = "capability_code", nullable = false, length = 50)
    private String capabilityCode;

    @Column(name = "parameters", nullable = false)
    @Builder.Default
    private String parameters = "{}";

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    @Builder.Default
    private CommandStatus status = CommandStatus.PENDING;

    @Column(name = "failure_code", length = 50)
    private String failureCode;

    @Column(name = "failure_message", length = 255)
    private String failureMessage;

    @Column(name = "requested_at", nullable = false)
    private Instant requestedAt;

    @Column(name = "sent_at")
    private Instant sentAt;

    @Column(name = "acknowledged_at")
    private Instant acknowledgedAt;

    @Column(name = "completed_at")
    private Instant completedAt;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    @Column(name = "protocol_version", nullable = false, length = 10)
    @Builder.Default
    private String protocolVersion = "1";

    /** Durable source lineage; ASSISTANT commands are not manual-owner evidence. */
    @Enumerated(EnumType.STRING)
    @Column(name = "origin_type", nullable = false, length = 20)
    @Builder.Default
    private DeviceCommandOrigin origin = DeviceCommandOrigin.OWNER;

    /** Direct, durable lineage for commands emitted by a Scene execution. */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "scene_execution_id")
    private SceneExecution sceneExecution;

    /** Capture metadata used by read-only ML extraction; it is not execution policy. */
    @Enumerated(EnumType.STRING)
    @Column(name = "data_environment", nullable = false, length = 20)
    @Builder.Default
    private DataEnvironment dataEnvironment = DataEnvironment.UNKNOWN;

    @Enumerated(EnumType.STRING)
    @Column(name = "physical_source", nullable = false, length = 24)
    @Builder.Default
    private PhysicalSource physicalSource = PhysicalSource.UNKNOWN;

    @CreationTimestamp
    @Column(name = "created_at", updatable = false)
    private Instant createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at")
    private Instant updatedAt;
}
