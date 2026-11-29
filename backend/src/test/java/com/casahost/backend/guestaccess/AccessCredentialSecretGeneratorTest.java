package com.casahost.backend.guestaccess;

import com.casahost.backend.guestaccess.service.AccessCredentialSecretGenerator;
import org.junit.jupiter.api.Test;

import java.security.SecureRandom;
import java.util.Base64;
import java.util.Locale;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AccessCredentialSecretGeneratorTest {

    private static final Pattern PIN = Pattern.compile("[0-9]{8}");

    @Test
    void generatesExactlyEightAsciiDigitsAndPreservesLeadingZeros() {
        AccessCredentialSecretGenerator generator = new AccessCredentialSecretGenerator(new SecureRandom() {
            @Override
            public int nextInt(int bound) {
                return 7;
            }
        });

        assertEquals("00000007", generator.generatePin());
        assertTrue(PIN.matcher(generator.generatePin()).matches());
    }

    @Test
    void remainsAsciiWhenDefaultLocaleUsesNonLatinDigits() {
        Locale previous = Locale.getDefault();
        try {
            Locale.setDefault(Locale.forLanguageTag("ar-EG"));
            AccessCredentialSecretGenerator generator = new AccessCredentialSecretGenerator(new SecureRandom() {
                @Override
                public int nextInt(int bound) {
                    return 7;
                }
            });

            assertEquals("00000007", generator.generatePin());
            assertTrue(PIN.matcher(generator.generatePin()).matches());
        } finally {
            Locale.setDefault(previous);
        }
    }

    @Test
    void generatesOpaqueBase64UrlPublicIdentifierFromSixteenBytes() {
        AccessCredentialSecretGenerator generator = new AccessCredentialSecretGenerator();

        String identifier = generator.generatePublicIdentifier();

        assertFalse(identifier.contains("="));
        assertEquals(16, Base64.getUrlDecoder().decode(identifier).length);
    }

    @Test
    void generatesOpaqueBase64UrlQrTokenFromThirtyTwoBytes() {
        AccessCredentialSecretGenerator generator = new AccessCredentialSecretGenerator();

        String first = generator.generateQrToken();
        String second = generator.generateQrToken();

        assertFalse(first.contains("="));
        assertEquals(32, Base64.getUrlDecoder().decode(first).length);
        assertNotEquals(first, second);
    }
}
