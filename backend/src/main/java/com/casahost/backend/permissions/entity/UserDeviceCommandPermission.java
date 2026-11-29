package com.casahost.backend.permissions.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.Instant;

@Entity
@Table(name = "user_device_command_permissions")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class UserDeviceCommandPermission {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_device_permission_id", nullable = false)
    private UserDevicePermission userDevicePermission;

    @Column(name = "capability_code", nullable = false, length = 50)
    private String capabilityCode;

    @Enumerated(EnumType.STRING)
    @Column(name = "effect", nullable = false, length = 20)
    @Builder.Default
    private PermissionEffect effect = PermissionEffect.INHERIT;

    @CreationTimestamp
    @Column(name = "created_at", updatable = false)
    private Instant createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at")
    private Instant updatedAt;
}
