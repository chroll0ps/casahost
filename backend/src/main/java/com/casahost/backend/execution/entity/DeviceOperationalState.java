package com.casahost.backend.execution.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.Instant;

@Entity
@Table(name = "device_operational_states")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class DeviceOperationalState {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "controllable_device_id", nullable = false, unique = true)
    private Long controllableDeviceId;

    @Column(name = "state_payload", nullable = false)
    @Builder.Default
    private String statePayload = "{}";

    @Column(name = "latest_telemetry", nullable = false)
    @Builder.Default
    private String latestTelemetry = "{}";

    /** Monotonic revision of accepted device STATE updates. */
    @Column(name = "state_revision", nullable = false)
    @Builder.Default
    private Long stateRevision = 0L;

    @Column(name = "last_confirmed_at")
    private Instant lastConfirmedAt; // NULL until first valid STATE message

    @CreationTimestamp
    @Column(name = "created_at", updatable = false)
    private Instant createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at")
    private Instant updatedAt;
}
