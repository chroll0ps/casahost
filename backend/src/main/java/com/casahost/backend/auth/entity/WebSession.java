package com.casahost.backend.auth.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import java.time.LocalDateTime;

@Entity
@Table(name = "web_sessions")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class WebSession {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "session_token_hash", nullable = false, unique = true, length = 255)
    private String sessionTokenHash;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "token_family", nullable = false, length = 100)
    private String tokenFamily;

    /** Safe session metadata used by the future Security Sessions directory. */
    @Column(name = "client_type", nullable = false, length = 20)
    @Builder.Default
    private String clientType = "WEB";

    @Column(name = "platform", length = 20)
    @Builder.Default
    private String platform = "UNKNOWN";

    @Column(name = "trusted_device_id")
    private Long trustedDeviceId;

    /** Only a one-way hash of the current opaque refresh secret is stored. */
    @Column(name = "refresh_token_hash", unique = true, length = 255)
    private String refreshTokenHash;

    /** Previous hash is retained only long enough to detect immediate replay. */
    @Column(name = "previous_refresh_token_hash", length = 255)
    private String previousRefreshTokenHash;

    @Column(name = "refresh_token_rotated_at")
    private LocalDateTime refreshTokenRotatedAt;

    @Column(name = "last_seen_update_at")
    private LocalDateTime lastSeenUpdateAt;

    @Column(name = "client_ip", length = 100)
    private String clientIp;

    @Column(name = "user_agent", length = 500)
    private String userAgent;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 50)
    @Builder.Default
    private SessionStatus status = SessionStatus.ACTIVE;

    @Column(name = "expires_at", nullable = false)
    private LocalDateTime expiresAt;

    @CreationTimestamp
    @Column(name = "created_at", updatable = false)
    private LocalDateTime createdAt;

    @Column(name = "last_seen_at")
    private LocalDateTime lastSeenAt;

    @Column(name = "revoked_at")
    private LocalDateTime revokedAt;

    public boolean isExpired() {
        return expiresAt == null || !LocalDateTime.now().isBefore(expiresAt);
    }
}
