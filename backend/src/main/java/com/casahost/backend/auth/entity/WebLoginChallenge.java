package com.casahost.backend.auth.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import java.time.LocalDateTime;

@Entity
@Table(name = "web_login_challenges")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class WebLoginChallenge {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "challenge_id", nullable = false, unique = true, length = 100)
    private String challengeId;

    @Column(name = "qr_payload", nullable = false, length = 500)
    private String qrPayload;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 50)
    @Builder.Default
    private ChallengeStatus status = ChallengeStatus.PENDING;

    @Column(name = "user_id")
    private Long userId;

    @Column(name = "trusted_device_id")
    private Long trustedDeviceId;

    @Column(name = "browser_binding_hash", length = 255)
    private String browserBindingHash;

    @Column(name = "expires_at", nullable = false)
    private LocalDateTime expiresAt;

    @CreationTimestamp
    @Column(name = "created_at", updatable = false)
    private LocalDateTime createdAt;

    @Column(name = "approved_at")
    private LocalDateTime approvedAt;

    @Column(name = "consumed_at")
    private LocalDateTime consumedAt;

    /** True when this challenge was created for the short-lived temporary code flow. */
    @Column(name = "temporary_code_requested", nullable = false)
    @Builder.Default
    private boolean temporaryCodeRequested = false;

    /** BCrypt hash of the one-time temporary web sign-in code. */
    @Column(name = "temporary_code_hash", length = 255)
    private String temporaryCodeHash;

    @Column(name = "temporary_code_issued_at")
    private LocalDateTime temporaryCodeIssuedAt;

    @Column(name = "temporary_code_expires_at")
    private LocalDateTime temporaryCodeExpiresAt;

    @Column(name = "temporary_code_consumed_at")
    private LocalDateTime temporaryCodeConsumedAt;

    @Column(name = "temporary_code_attempts", nullable = false)
    @Builder.Default
    private int temporaryCodeAttempts = 0;

    @Column(name = "temporary_code_max_attempts", nullable = false)
    @Builder.Default
    private int temporaryCodeMaxAttempts = 5;

    public boolean isExpired() {
        return LocalDateTime.now().isAfter(expiresAt);
    }
}
