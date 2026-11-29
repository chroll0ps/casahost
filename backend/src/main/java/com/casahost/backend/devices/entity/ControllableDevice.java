package com.casahost.backend.devices.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "controllable_devices")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ControllableDevice {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "device_key", nullable = false, unique = true, length = 100)
    private String deviceKey;

    @Column(name = "display_name", nullable = false)
    private String displayName;

    @Enumerated(EnumType.STRING)
    @Column(name = "device_type", nullable = false, length = 50)
    private DeviceType deviceType;

    @Enumerated(EnumType.STRING)
    @Column(name = "configuration_status", nullable = false, length = 50)
    @Builder.Default
    private ConfigurationStatus configurationStatus = ConfigurationStatus.ACTIVE;

    @Column(name = "property_id", nullable = false)
    private Long propertyId;

    @Column(name = "room_id")
    private Long roomId;

    @Column(name = "controller_node_id")
    private Long controllerNodeId;

    @OneToMany(mappedBy = "controllableDevice", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.EAGER)
    @Builder.Default
    private List<DeviceCapability> capabilities = new ArrayList<>();

    @CreationTimestamp
    @Column(name = "created_at", updatable = false)
    private LocalDateTime createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at")
    private LocalDateTime updatedAt;
}
