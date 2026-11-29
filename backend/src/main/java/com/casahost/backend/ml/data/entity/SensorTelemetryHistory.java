package com.casahost.backend.ml.data.entity;

import com.casahost.backend.ml.data.DataEnvironment;
import com.casahost.backend.ml.data.PhysicalSource;
import jakarta.persistence.*;
import lombok.*;

import java.math.BigDecimal;
import java.time.Instant;

/** Append-only normalized sensor observation; raw MQTT payloads are never stored here. */
@Entity
@Table(name = "sensor_telemetry_history", indexes = {
        @Index(name = "idx_sensor_history_property_observed", columnList = "property_id,observed_at"),
        @Index(name = "idx_sensor_history_device_observed", columnList = "controllable_device_id,observed_at"),
        @Index(name = "idx_sensor_history_property_capability", columnList = "property_id,capability_code,observed_at")
})
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SensorTelemetryHistory {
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

    @Column(name = "capability_code", nullable = false, length = 50)
    private String capabilityCode;

    @Column(name = "value_type", nullable = false, length = 12)
    private String valueType;

    @Column(name = "numeric_value", precision = 20, scale = 6)
    private BigDecimal numericValue;

    @Column(name = "boolean_value")
    private Boolean booleanValue;

    @Column(length = 20)
    private String unit;

    @Column(name = "observed_at", nullable = false)
    private Instant observedAt;

    @Column(name = "received_at", nullable = false)
    private Instant receivedAt;

    @Enumerated(EnumType.STRING)
    @Column(name = "data_environment", nullable = false, length = 20)
    @Builder.Default
    private DataEnvironment dataEnvironment = DataEnvironment.UNKNOWN;

    @Enumerated(EnumType.STRING)
    @Column(name = "physical_source", nullable = false, length = 24)
    @Builder.Default
    private PhysicalSource physicalSource = PhysicalSource.UNKNOWN;

    @Column(name = "value_fingerprint", nullable = false, length = 64)
    private String valueFingerprint;
}
