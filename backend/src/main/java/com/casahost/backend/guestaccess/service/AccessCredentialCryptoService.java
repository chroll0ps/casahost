package com.casahost.backend.guestaccess.service;

import com.casahost.backend.guestaccess.config.GuestAccessCredentialProperties;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Base64;
import java.util.regex.Pattern;

/** G3A one-way PIN and QR primitives. No presentation orchestration is included. */
@Component
public class AccessCredentialCryptoService {

    private static final Pattern PIN_PATTERN = Pattern.compile("[0-9]{8}");
    private static final Pattern QR_TOKEN_PATTERN = Pattern.compile("[A-Za-z0-9_-]{43}");
    private static final String QR_WRAPPER_PREFIX = "casahost://access/v1/";

    private final PasswordEncoder passwordEncoder;
    private final GuestAccessCredentialProperties properties;
    private final String dummyPinHash;

    public AccessCredentialCryptoService(PasswordEncoder passwordEncoder,
                                         GuestAccessCredentialProperties properties,
                                         AccessCredentialSecretGenerator generator) {
        this.passwordEncoder = passwordEncoder;
        this.properties = properties;
        // Generated once per application instance when a pepper is available;
        // never generated per lookup request.  Keeping this component available
        // without a pepper allows QR-only operation while PINs are disabled.
        if (properties.getPepper() == null || properties.getPepper().isBlank()) {
            this.dummyPinHash = null;
        } else {
            String dummyPin = generator.generatePin();
            this.dummyPinHash = passwordEncoder.encode(pepperedPin(dummyPin));
        }
    }

    public String normalizePin(String pin) {
        if (pin == null || !PIN_PATTERN.matcher(pin).matches()) {
            throw new IllegalArgumentException("PIN must contain exactly eight ASCII digits");
        }
        return pin;
    }

    public String hashPin(String pin) {
        return passwordEncoder.encode(pepperedPin(normalizePin(pin)));
    }

    /**
     * Verifies against a real BCrypt hash or the once-generated dummy hash when
     * no credential was found. This is the timing-equalized primitive for G3B.
     */
    public boolean matchesPinOrDummy(String pin, String storedHash) {
        String peppered = pepperedPin(normalizePin(pin));
        if ((storedHash == null || storedHash.isBlank()) && dummyPinHash == null) {
            throw new IllegalStateException("PIN verification is not configured");
        }
        return passwordEncoder.matches(peppered, storedHash == null || storedHash.isBlank()
                ? dummyPinHash : storedHash);
    }

    public String normalizeQrToken(String presentation) {
        if (presentation == null || presentation.isEmpty()) {
            throw new IllegalArgumentException("QR token is required");
        }
        String raw = presentation.startsWith(QR_WRAPPER_PREFIX)
                ? presentation.substring(QR_WRAPPER_PREFIX.length()) : presentation;
        if (!raw.equals(raw.trim()) || raw.indexOf('?') >= 0 || raw.indexOf('#') >= 0
                || !QR_TOKEN_PATTERN.matcher(raw).matches()) {
            throw new IllegalArgumentException("QR token format is invalid");
        }
        final byte[] decoded;
        try {
            decoded = Base64.getUrlDecoder().decode(raw);
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("QR token format is invalid", ex);
        }
        if (decoded.length != 32
                || !Base64.getUrlEncoder().withoutPadding().encodeToString(decoded).equals(raw)) {
            throw new IllegalArgumentException("QR token format is invalid");
        }
        return raw;
    }

    public String qrTokenDigest(String presentation) {
        byte[] digest;
        try {
            digest = MessageDigest.getInstance("SHA-256")
                    .digest(normalizeQrToken(presentation).getBytes(StandardCharsets.US_ASCII));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException("SHA-256 is unavailable", impossible);
        }
        return lowercaseHex(digest);
    }

    private String pepperedPin(String pin) {
        byte[] pepper = properties.requirePepper().getBytes(StandardCharsets.UTF_8);
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(pepper, "HmacSHA256"));
            return lowercaseHex(mac.doFinal(pin.getBytes(StandardCharsets.US_ASCII)));
        } catch (Exception ex) {
            throw new IllegalStateException("PIN peppering is unavailable", ex);
        }
    }

    private String lowercaseHex(byte[] bytes) {
        StringBuilder result = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) {
            result.append(Character.forDigit((value >>> 4) & 0x0f, 16));
            result.append(Character.forDigit(value & 0x0f, 16));
        }
        return result.toString();
    }
}
