package com.casahost.backend.scenes.entity;

import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.execution.entity.DeviceCommand;
import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;

@Entity
@Table(name = "scene_execution_actions")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class SceneExecutionAction {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "scene_execution_id", nullable = false)
    @ToString.Exclude
    private SceneExecution sceneExecution;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "scene_action_id")
    private SceneAction sceneAction;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "device_command_id")
    private DeviceCommand deviceCommand;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "controllable_device_id", nullable = false)
    private ControllableDevice controllableDevice;

    @Column(name = "device_key", nullable = false, length = 100)
    private String deviceKey;

    @Column(name = "device_display_name", nullable = false, length = 255)
    private String deviceDisplayName;

    @Column(name = "capability_code", nullable = false, length = 50)
    private String capabilityCode;

    @Column(name = "parameters_json", nullable = false, columnDefinition = "TEXT")
    @Builder.Default
    private String parametersJson = "{}";

    @Column(name = "execution_order", nullable = false)
    private Integer executionOrder;

    @Column(nullable = false, length = 30)
    @Builder.Default
    private String status = "PENDING";

    @Column(length = 50)
    private String failureCode;

    @Column(length = 500)
    private String failureMessage;

    private Instant startedAt;
    private Instant completedAt;
}
