package com.casahost.backend.guestaccess;

import com.casahost.backend.guestaccess.config.GuestAccessCredentialProperties;
import com.casahost.backend.guestaccess.service.AccessCredentialCryptoService;
import com.casahost.backend.guestaccess.service.AccessCredentialSecretGenerator;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.password.PasswordEncoder;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AccessCredentialCryptoServiceTest {

    @Test
    void hashesPepperedPinWithBcryptAndVerifiesOnlyTheCorrectPin() {
        AccessCredentialCryptoService service = service("test-pepper");

        String hash = service.hashPin("00001234");

        assertTrue(hash.startsWith("$2"));
        assertFalse(hash.equals("00001234"));
        assertTrue(service.matchesPinOrDummy("00001234", hash));
        assertFalse(service.matchesPinOrDummy("00001235", hash));
    }

    @Test
    void appliesHmacSha256AsLowercaseHexBeforePasswordEncoder() throws Exception {
        RecordingEncoder encoder = new RecordingEncoder();
        AccessCredentialCryptoService service = new AccessCredentialCryptoService(
                encoder, properties("test-pepper"), new AccessCredentialSecretGenerator());

        service.hashPin("00001234");

        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec("test-pepper".getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        String expected = lowercaseHex(mac.doFinal("00001234".getBytes(StandardCharsets.US_ASCII)));
        assertEquals(expected, encoder.lastEncodedInput);
        assertEquals(64, expected.length());
        assertTrue(expected.matches("[0-9a-f]{64}"));
    }

    @Test
    void usesAOnceGeneratedDummyHashWhenNoCredentialHashExists() {
        RecordingEncoder encoder = new RecordingEncoder();
        AccessCredentialCryptoService service = new AccessCredentialCryptoService(
                encoder, properties("test-pepper"), new AccessCredentialSecretGenerator());
        int encodesAfterConstruction = encoder.encodeCalls;

        service.matchesPinOrDummy("12345678", null);

        assertEquals(encodesAfterConstruction, encoder.encodeCalls);
        assertTrue(encoder.lastComparedHash != null && !encoder.lastComparedHash.isBlank());
    }

    @Test
    void enforcesAsciiEightDigitPinWithoutTrimmingOrUnicodeDigits() {
        AccessCredentialCryptoService service = service("test-pepper");

        assertEquals("00000001", service.normalizePin("00000001"));
        assertThrows(IllegalArgumentException.class, () -> service.normalizePin("1234567"));
        assertThrows(IllegalArgumentException.class, () -> service.normalizePin("１２３４５６７８"));
        assertThrows(IllegalArgumentException.class, () -> service.normalizePin(" 12345678"));
    }

    @Test
    void producesStrictQrDigestAndAcceptsOnlyCanonicalV1Wrapper() {
        AccessCredentialSecretGenerator generator = new AccessCredentialSecretGenerator();
        AccessCredentialCryptoService service = service("test-pepper");
        String token = generator.generateQrToken();

        assertEquals(token, service.normalizeQrToken(token));
        assertEquals(token, service.normalizeQrToken("casahost://access/v1/" + token));
        String digest = service.qrTokenDigest(token);
        assertEquals(64, digest.length());
        assertTrue(digest.matches("[0-9a-f]{64}"));
        assertFalse(digest.equals(token));
        assertEquals(digest, service.qrTokenDigest("casahost://access/v1/" + token));
    }

    @Test
    void rejectsNonCanonicalQrPresentations() {
        AccessCredentialCryptoService service = service("test-pepper");
        String token = new AccessCredentialSecretGenerator().generateQrToken();

        assertThrows(IllegalArgumentException.class,
                () -> service.normalizeQrToken("https://access/v1/" + token));
        assertThrows(IllegalArgumentException.class,
                () -> service.normalizeQrToken("casahost://access/v2/" + token));
        assertThrows(IllegalArgumentException.class,
                () -> service.normalizeQrToken("casahost://access/v1/" + token + "?x=1"));
        assertThrows(IllegalArgumentException.class,
                () -> service.normalizeQrToken("casahost://access/v1/" + token + "#fragment"));
        assertThrows(IllegalArgumentException.class,
                () -> service.normalizeQrToken(token + "="));
        assertThrows(IllegalArgumentException.class,
                () -> service.normalizeQrToken(token.substring(0, token.length() - 1)));
    }

    @Test
    void pepperIsRequiredOnlyWhenPinFunctionalityIsEnabled() {
        GuestAccessCredentialProperties disabled = properties(null);
        disabled.setEnabled(false);
        disabled.validate();
        assertThrows(IllegalStateException.class, disabled::requirePepper);

        GuestAccessCredentialProperties enabled = properties(null);
        enabled.setEnabled(true);
        IllegalStateException error = assertThrows(IllegalStateException.class, enabled::validate);
        assertFalse(error.getMessage().contains("secret"));
    }

    @Test
    void explicitTestPepperAllowsPinPrimitive() {
        GuestAccessCredentialProperties properties = properties("explicit-test-pepper");
        properties.setEnabled(true);
        properties.validate();
        assertTrue(service(properties).hashPin("12345678").startsWith("$2"));
    }

    private AccessCredentialCryptoService service(String pepper) {
        return service(properties(pepper));
    }

    private AccessCredentialCryptoService service(GuestAccessCredentialProperties properties) {
        return new AccessCredentialCryptoService(
                new org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder(),
                properties, new AccessCredentialSecretGenerator());
    }

    private GuestAccessCredentialProperties properties(String pepper) {
        GuestAccessCredentialProperties properties = new GuestAccessCredentialProperties();
        properties.setPepper(pepper);
        return properties;
    }

    private static String lowercaseHex(byte[] bytes) {
        StringBuilder value = new StringBuilder(bytes.length * 2);
        for (byte current : bytes) {
            value.append(Character.forDigit((current >>> 4) & 0x0f, 16));
            value.append(Character.forDigit(current & 0x0f, 16));
        }
        return value.toString();
    }

    private static final class RecordingEncoder implements PasswordEncoder {
        private String lastEncodedInput;
        private String lastComparedHash;
        private int encodeCalls;

        @Override
        public String encode(CharSequence rawPassword) {
            encodeCalls++;
            lastEncodedInput = rawPassword.toString();
            return "recorded-hash-" + encodeCalls;
        }

        @Override
        public boolean matches(CharSequence rawPassword, String encodedPassword) {
            lastComparedHash = encodedPassword;
            return false;
        }
    }
}
