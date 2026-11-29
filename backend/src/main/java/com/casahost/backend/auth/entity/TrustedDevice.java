package com.casahost.backend.auth.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import java.time.LocalDateTime;

@Entity
@Table(name = "trusted_devices")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TrustedDevice {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "device_name", nullable = false)
    private String deviceName;

    @Enumerated(EnumType.STRING)
    @Column(name = "device_type", nullable = false, length = 50)
    @Builder.Default
    private DeviceType deviceType = DeviceType.PHONE;

    @Column(name = "credential_fingerprint", nullable = false)
    private String credentialFingerprint;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 50)
    @Builder.Default
    private DeviceEnrollmentStatus status = DeviceEnrollmentStatus.ACTIVE;

    @Column(name = "last_active_at")
    private LocalDateTime lastActiveAt;

    @CreationTimestamp
    @Column(name = "enrolled_at", updatable = false)
    private LocalDateTime enrolledAt;

    @Column(name = "revoked_at")
    private LocalDateTime revokedAt;

    /** Base64-encoded SubjectPublicKeyInfo for the device-bound approval key. */
    @Column(name = "approval_public_key", length = 4096)
    private String approvalPublicKey;

    @Column(name = "approval_key_algorithm", length = 32)
    private String approvalKeyAlgorithm;

    /** Server-derived SHA-256 identifier of the registered public key. */
    @Column(name = "approval_key_id", length = 64, unique = true)
    private String approvalKeyId;

    @Column(name = "approval_key_registered_at")
    private LocalDateTime approvalKeyRegisteredAt;

    @Column(name = "approval_key_revoked_at")
    private LocalDateTime approvalKeyRevokedAt;
}
