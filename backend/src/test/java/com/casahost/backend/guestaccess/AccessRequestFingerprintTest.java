package com.casahost.backend.guestaccess;

import com.casahost.backend.guestaccess.service.AccessRequestFingerprint;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

class AccessRequestFingerprintTest {

    @Test
    void fingerprintIsCanonicalAndIndependentOfRequestId() {
        AccessRequestFingerprint fingerprint = new AccessRequestFingerprint();
        String first = fingerprint.sha256(4L, 1L, 6L);
        String retry = fingerprint.sha256(4L, 1L, 6L);
        String differentPass = fingerprint.sha256(4L, 1L, 7L);

        assertEquals(first, retry);
        assertNotEquals(first, differentPass);
        assertEquals(64, first.length());
    }
}
