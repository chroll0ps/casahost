package com.casahost.backend.execution.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.Instant;

@Entity
@Table(name = "controller_operational_states")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ControllerOperationalState {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "controller_node_id", nullable = false, unique = true)
    private Long controllerNodeId;

    @Enumerated(EnumType.STRING)
    @Column(name = "availability_status", nullable = false, length = 20)
    @Builder.Default
    private ControllerAvailability availabilityStatus = ControllerAvailability.OFFLINE;

    @Column(name = "applied_configuration_version")
    private Long appliedConfigurationVersion; // NULL until first CONFIG_ACK(APPLIED)

    @Column(name = "ip_address", length = 45)
    private String ipAddress;

    @Column(name = "firmware_version", length = 50)
    private String firmwareVersion;

    @Column(name = "last_seen_at")
    private Instant lastSeenAt; // NULL until first valid connection/message

    @CreationTimestamp
    @Column(name = "created_at", updatable = false)
    private Instant createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at")
    private Instant updatedAt;
}
