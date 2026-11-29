package com.casahost.backend.guestaccess.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import lombok.AccessLevel;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import org.hibernate.annotations.CreationTimestamp;

import java.time.Instant;
import java.time.Duration;
import java.util.Objects;

/**
 * Durable credential metadata and one-way secret material for an AccessPass.
 *
 * <p>This entity intentionally has no public setters and no generated
 * {@code toString}. Secret hashes are implementation details and the active
 * slot is controlled by the domain lifecycle rather than caller input.</p>
 */
@Entity
@Table(name = "access_credentials")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
@EqualsAndHashCode(onlyExplicitlyIncluded = true)
public class AccessCredential {

    public static final short ACTIVE_SLOT = 1;

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @EqualsAndHashCode.Include
    private Long id;

    @Column(name = "property_id", nullable = false, updatable = false)
    private Long propertyId;

    @Column(name = "access_pass_id", nullable = false, updatable = false)
    private Long accessPassId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16, updatable = false)
    private AccessCredentialType type;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private AccessCredentialStatus status;

    @Column(name = "public_identifier", nullable = false, length = 64, updatable = false)
    private String publicIdentifier;

    @Column(name = "pin_hash", length = 255, updatable = false)
    private String pinHash;

    @Column(name = "qr_token_hash", length = 64, updatable = false)
    private String qrTokenHash;

    @Column(name = "failed_attempts", nullable = false)
    private int failedAttempts;

    @Column(name = "locked_until")
    private Instant lockedUntil;

    @Column(name = "active_slot")
    private Short activeSlot;

    @Column(name = "created_by_user_id", nullable = false, updatable = false)
    private Long createdByUserId;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "revoked_at")
    private Instant revokedAt;

    @Column(name = "revoked_by_user_id")
    private Long revokedByUserId;

    @Column(name = "revocation_reason", length = 500)
    private String revocationReason;

    @Version
    @Column(nullable = false)
    private Long version;

    private AccessCredential(Long propertyId,
                             Long accessPassId,
                             AccessCredentialType type,
                             String publicIdentifier,
                             String pinHash,
                             String qrTokenHash,
                             Long createdByUserId) {
        this.propertyId = Objects.requireNonNull(propertyId, "propertyId is required");
        this.accessPassId = Objects.requireNonNull(accessPassId, "accessPassId is required");
        this.type = Objects.requireNonNull(type, "credential type is required");
        this.publicIdentifier = requireText(publicIdentifier, "publicIdentifier");
        this.createdByUserId = Objects.requireNonNull(createdByUserId, "createdByUserId is required");
        this.status = AccessCredentialStatus.ACTIVE;
        this.activeSlot = ACTIVE_SLOT;
        this.failedAttempts = 0;
        this.version = 0L;
        this.pinHash = pinHash;
        this.qrTokenHash = qrTokenHash;
        validateMaterial();
    }

    public static AccessCredential activePin(Long propertyId,
                                             Long accessPassId,
                                             String publicIdentifier,
                                             String pinHash,
                                             Long createdByUserId) {
        return new AccessCredential(propertyId, accessPassId, AccessCredentialType.PIN,
                publicIdentifier, requireText(pinHash, "pinHash"), null, createdByUserId);
    }

    public static AccessCredential activeQr(Long propertyId,
                                            Long accessPassId,
                                            String publicIdentifier,
                                            String qrTokenHash,
                                            Long createdByUserId) {
        return new AccessCredential(propertyId, accessPassId, AccessCredentialType.QR,
                publicIdentifier, null, requireText(qrTokenHash, "qrTokenHash"), createdByUserId);
    }

    /**
     * Terminal lifecycle transition used by the future rotation/revocation
     * service. It releases the database active slot without deleting history.
     */
    public void revoke(Instant revokedAt, Long revokedByUserId, String reason) {
        this.status = AccessCredentialStatus.REVOKED;
        this.activeSlot = null;
        this.revokedAt = Objects.requireNonNull(revokedAt, "revokedAt is required");
        this.revokedByUserId = revokedByUserId;
        this.revocationReason = reason;
    }

    /** Returns whether a PIN lockout is active at the supplied instant. */
    public boolean isPinLockedAt(Instant now) {
        return lockedUntil != null && now.isBefore(lockedUntil);
    }

    /** Resets the PIN failure window after a successful verification. */
    public void markPinVerified() {
        this.failedAttempts = 0;
        this.lockedUntil = null;
    }

    /**
     * Records one failed PIN verification under the caller's credential-row
     * lock.  Expired lockouts start a new failure window and active lockouts
     * are never incremented.
     */
    public void recordFailedPinAttempt(Instant now, int maximumFailures, Duration lockoutDuration) {
        if (isPinLockedAt(now)) {
            return;
        }
        if (lockedUntil != null && !now.isBefore(lockedUntil)) {
            failedAttempts = 0;
            lockedUntil = null;
        }
        failedAttempts = Math.min(maximumFailures, failedAttempts + 1);
        if (failedAttempts >= maximumFailures) {
            lockedUntil = now.plus(lockoutDuration);
        }
    }

    private void validateMaterial() {
        boolean valid = (type == AccessCredentialType.PIN && pinHash != null && qrTokenHash == null)
                || (type == AccessCredentialType.QR && pinHash == null && qrTokenHash != null);
        if (!valid) {
            throw new IllegalArgumentException("Credential secret material does not match its type");
        }
    }

    private static String requireText(String value, String field) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException(field + " is required");
        }
        return value;
    }
}
