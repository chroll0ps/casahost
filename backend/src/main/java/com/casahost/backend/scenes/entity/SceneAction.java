package com.casahost.backend.scenes.entity;

import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.ControllableDevice;
import jakarta.persistence.*;
import lombok.*;

@Entity
@Table(name = "scene_actions")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class SceneAction {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "scene_id", nullable = false)
    @ToString.Exclude
    private Scene scene;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "controllable_device_id", nullable = false)
    private ControllableDevice controllableDevice;

    @Enumerated(EnumType.STRING)
    @Column(name = "capability_code", nullable = false, length = 50)
    private CapabilityCode capabilityCode;

    @Column(name = "parameters_json", nullable = false, columnDefinition = "TEXT")
    @Builder.Default
    private String parametersJson = "{}";

    @Column(name = "execution_order", nullable = false)
    private Integer executionOrder;

    @Column(nullable = false)
    @Builder.Default
    private boolean enabled = true;
}
