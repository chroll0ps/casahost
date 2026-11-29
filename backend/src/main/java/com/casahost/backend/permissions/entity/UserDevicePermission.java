package com.casahost.backend.permissions.entity;

import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.users.entity.User;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "user_device_permissions")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class UserDevicePermission {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    private User user;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "controllable_device_id", nullable = false)
    private ControllableDevice controllableDevice;

    @Enumerated(EnumType.STRING)
    @Column(name = "view_effect", nullable = false, length = 20)
    @Builder.Default
    private PermissionEffect viewEffect = PermissionEffect.INHERIT;

    @Enumerated(EnumType.STRING)
    @Column(name = "control_effect", nullable = false, length = 20)
    @Builder.Default
    private PermissionEffect controlEffect = PermissionEffect.INHERIT;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    @Builder.Default
    private PermissionStatus status = PermissionStatus.ACTIVE;

    @Column(name = "valid_from")
    private Instant validFrom;

    @Column(name = "valid_until")
    private Instant validUntil;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "created_by_admin_id")
    private User createdByAdmin;

    @OneToMany(mappedBy = "userDevicePermission", cascade = CascadeType.ALL, orphanRemoval = true)
    @Builder.Default
    private List<UserDeviceCommandPermission> commandPermissions = new ArrayList<>();

    @CreationTimestamp
    @Column(name = "created_at", updatable = false)
    private Instant createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at")
    private Instant updatedAt;
}
