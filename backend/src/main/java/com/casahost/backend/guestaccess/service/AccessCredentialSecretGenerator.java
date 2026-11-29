package com.casahost.backend.guestaccess.service;

import org.springframework.stereotype.Component;

import java.security.SecureRandom;
import java.util.Base64;
import java.util.Objects;

/** Generates opaque G3 credential material without embedding business identifiers. */
@Component
public class AccessCredentialSecretGenerator {

    private static final int PIN_BOUND = 100_000_000;
    private static final int PUBLIC_IDENTIFIER_BYTES = 16;
    private static final int QR_TOKEN_BYTES = 32;

    private final SecureRandom secureRandom;

    public AccessCredentialSecretGenerator() {
        this(new SecureRandom());
    }

    public AccessCredentialSecretGenerator(SecureRandom secureRandom) {
        this.secureRandom = Objects.requireNonNull(secureRandom, "secureRandom");
    }

    /** Returns exactly eight ASCII digits, including leading zeroes. */
    public String generatePin() {
        return String.format(java.util.Locale.ROOT, "%08d", secureRandom.nextInt(PIN_BOUND));
    }

    /** Returns an opaque, non-secret public lookup identifier. */
    public String generatePublicIdentifier() {
        return encodeRandomBytes(PUBLIC_IDENTIFIER_BYTES);
    }

    /** Returns the raw opaque QR token. The raw value must never be persisted. */
    public String generateQrToken() {
        return encodeRandomBytes(QR_TOKEN_BYTES);
    }

    private String encodeRandomBytes(int byteCount) {
        byte[] value = new byte[byteCount];
        secureRandom.nextBytes(value);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(value);
    }
}
