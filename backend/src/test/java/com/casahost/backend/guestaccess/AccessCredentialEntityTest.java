package com.casahost.backend.guestaccess;

import com.casahost.backend.guestaccess.entity.AccessCredential;
import com.casahost.backend.guestaccess.entity.AccessCredentialStatus;
import com.casahost.backend.guestaccess.entity.AccessCredentialType;
import jakarta.persistence.Version;
import org.junit.jupiter.api.Test;

import java.time.Instant;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AccessCredentialEntityTest {

    @Test
    void activeFactoriesOwnTheActiveSlotAndMatchTheirMaterialType() {
        AccessCredential pin = AccessCredential.activePin(4L, 6L, "public-pin", "$2-pin", 7L);
        AccessCredential qr = AccessCredential.activeQr(4L, 6L, "public-qr", "a".repeat(64), 7L);

        assertEquals(AccessCredentialType.PIN, pin.getType());
        assertEquals(AccessCredentialStatus.ACTIVE, pin.getStatus());
        assertEquals(Short.valueOf((short) 1), pin.getActiveSlot());
        assertEquals(AccessCredentialType.QR, qr.getType());
        assertEquals(AccessCredentialStatus.ACTIVE, qr.getStatus());
        assertEquals(Short.valueOf((short) 1), qr.getActiveSlot());
        assertEquals(0, qr.getFailedAttempts());
        assertNull(qr.getLockedUntil());
    }

    @Test
    void revokeReleasesTheSlotWithoutDeletingTheCredential() {
        AccessCredential credential = AccessCredential.activePin(4L, 6L, "public-pin", "$2-pin", 7L);

        credential.revoke(Instant.parse("2026-09-06T12:00:00Z"), 7L, "ROTATED");

        assertEquals(AccessCredentialStatus.REVOKED, credential.getStatus());
        assertNull(credential.getActiveSlot());
        assertFalse(credential.getRevokedAt() == null);
        assertEquals("ROTATED", credential.getRevocationReason());
    }

    @Test
    void stringRepresentationDoesNotContainSecretMaterial() {
        AccessCredential credential = AccessCredential.activePin(4L, 6L, "public-pin", "pin-hash-secret", 7L);
        AccessCredential qrCredential = AccessCredential.activeQr(4L, 6L, "public-qr", "qr-token-hash-secret", 7L);

        assertFalse(credential.toString().contains("pin-hash-secret"));
        assertFalse(credential.toString().contains("qr-token-secret"));
        assertFalse(qrCredential.toString().contains("qr-token-hash-secret"));
    }

    @Test
    void mapsOptimisticVersion() throws NoSuchFieldException {
        assertTrue(AccessCredential.class.getDeclaredField("version").isAnnotationPresent(Version.class));
    }
}
