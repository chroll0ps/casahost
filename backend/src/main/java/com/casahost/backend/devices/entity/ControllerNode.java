package com.casahost.backend.devices.entity;

import com.casahost.backend.ml.data.PhysicalSource;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.LocalDateTime;

@Entity
@Table(name = "controller_nodes")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ControllerNode {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "controller_key", nullable = false, unique = true, length = 100)
    private String controllerKey;

    @Column(nullable = false)
    private String name;

    @Enumerated(EnumType.STRING)
    @Column(name = "controller_type", nullable = false, length = 50)
    private ControllerNodeType controllerType;

    @Column(name = "property_id", nullable = false)
    private Long propertyId;

    @Column(name = "room_id")
    private Long roomId;

    @Column(name = "box_id", unique = true, length = 100)
    private String boxId;

    @Column(name = "hardware_uid", length = 100)
    private String hardwareUid;

    @Column(name = "mac_address", length = 100)
    private String macAddress;

    @Column(name = "firmware_version", length = 50)
    private String firmwareVersion;

    /** Nullable for simulation nodes; a physical asset can be assigned to only one node. */
    @OneToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "hardware_asset_id")
    private HardwareAsset hardwareAsset;

    /** Explicit physical-source classification; legacy rows remain UNKNOWN. */
    @Enumerated(EnumType.STRING)
    @Column(name = "physical_source", nullable = false, length = 24)
    @Builder.Default
    private PhysicalSource physicalSource = PhysicalSource.UNKNOWN;

    @Column(name = "hardware_assigned_at")
    private LocalDateTime hardwareAssignedAt;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 50)
    @Builder.Default
    private ControllerStatus status = ControllerStatus.ACTIVE;

    @Column(name = "configuration_version", nullable = false)
    @Builder.Default
    private Long configurationVersion = 1L;

    @CreationTimestamp
    @Column(name = "created_at", updatable = false)
    private LocalDateTime createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at")
    private LocalDateTime updatedAt;
}
