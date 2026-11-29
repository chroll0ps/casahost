package com.casahost.backend.devices.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.*;

import java.math.BigDecimal;

@Entity
@Table(name = "device_capabilities", uniqueConstraints = {
    @UniqueConstraint(name = "uk_device_capability", columnNames = {"controllable_device_id", "capability_code"})
})
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class DeviceCapability {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "controllable_device_id", nullable = false)
    @JsonIgnore
    @ToString.Exclude
    @EqualsAndHashCode.Exclude
    private ControllableDevice controllableDevice;

    @Enumerated(EnumType.STRING)
    @Column(name = "capability_code", nullable = false, length = 50)
    private CapabilityCode capabilityCode;

    @Enumerated(EnumType.STRING)
    @Column(name = "value_type", nullable = false, length = 20)
    @Builder.Default
    private ValueType valueType = ValueType.ACTION;

    @Column(name = "min_value", precision = 10, scale = 2)
    private BigDecimal minValue;

    @Column(name = "max_value", precision = 10, scale = 2)
    private BigDecimal maxValue;

    @Column(length = 20)
    private String unit;

    @Column(name = "allowed_values_json", columnDefinition = "TEXT")
    private String allowedValuesJson;
}
