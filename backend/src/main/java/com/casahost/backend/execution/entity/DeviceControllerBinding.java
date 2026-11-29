package com.casahost.backend.execution.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.Instant;

@Entity
@Table(name = "device_controller_bindings")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class DeviceControllerBinding {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "controllable_device_id", nullable = false, unique = true)
    private Long controllableDeviceId;

    @Enumerated(EnumType.STRING)
    @Column(name = "binding_type", nullable = false, length = 30)
    private BindingType bindingType;

    @Column(name = "binding_config", nullable = false)
    @Builder.Default
    private String bindingConfig = "{}";

    @CreationTimestamp
    @Column(name = "created_at", updatable = false)
    private Instant createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at")
    private Instant updatedAt;
}
