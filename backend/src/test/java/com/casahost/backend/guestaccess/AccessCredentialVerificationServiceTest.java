package com.casahost.backend.guestaccess;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.guestaccess.config.GuestAccessCredentialProperties;
import com.casahost.backend.guestaccess.entity.AccessCredential;
import com.casahost.backend.guestaccess.entity.AccessCredentialType;
import com.casahost.backend.guestaccess.repository.AccessCredentialRepository;
import com.casahost.backend.guestaccess.service.AccessCredentialCryptoService;
import com.casahost.backend.guestaccess.service.AccessCredentialPresentationException;
import com.casahost.backend.guestaccess.service.AccessCredentialSecretGenerator;
import com.casahost.backend.guestaccess.service.AccessCredentialVerificationService;
import com.casahost.backend.guestaccess.service.PresentCredentialCommand;
import com.casahost.backend.guestaccess.service.ResolvedAccessCredential;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.SimpleTransactionStatus;

import java.lang.reflect.Field;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AccessCredentialVerificationServiceTest {

    private static final Long PROPERTY_ID = 4L;
    private static final Long POINT_ID = 1L;
    private static final Long PASS_ID = 6L;
    private static final Instant NOW = Instant.parse("2026-09-06T12:00:00Z");

    private AccessCredentialRepository repository;
    private SecurityAuditService audit;
    private AccessCredentialCryptoService crypto;
    private AccessCredentialVerificationService service;
    private AccessCredential credential;

    @BeforeEach
    void setUp() throws Exception {
        repository = mock(AccessCredentialRepository.class);
        audit = mock(SecurityAuditService.class);
        GuestAccessCredentialProperties properties = new GuestAccessCredentialProperties();
        properties.setEnabled(true);
        properties.setPepper("g3b-test-pepper");
        properties.validate();
        crypto = new AccessCredentialCryptoService(new BCryptPasswordEncoder(), properties,
                new AccessCredentialSecretGenerator());
        credential = AccessCredential.activePin(PROPERTY_ID, PASS_ID, "public-pin", crypto.hashPin("12345678"), 9L);
        setId(credential, 10L);

        PlatformTransactionManager txManager = mock(PlatformTransactionManager.class);
        when(txManager.getTransaction(any(TransactionDefinition.class)))
                .thenAnswer(invocation -> new SimpleTransactionStatus());
        service = new AccessCredentialVerificationService(repository, crypto, properties, audit,
                Clock.fixed(NOW, ZoneOffset.UTC), txManager);
        when(repository.findByPropertyIdAndPublicIdentifierAndType(
                PROPERTY_ID, "public-pin", AccessCredentialType.PIN)).thenReturn(Optional.of(credential));
        when(repository.findByPropertyIdAndIdForUpdate(PROPERTY_ID, 10L)).thenReturn(Optional.of(credential));
    }

    @Test
    void correctPinResolvesPassAndResetsFailures() {
        ResolvedAccessCredential result = service.verify(pinCommand("12345678"));

        assertEquals(PASS_ID, result.accessPassId());
        assertEquals(0, credential.getFailedAttempts());
        verify(audit).recordEvent(any(String.class), any(), any(), any(), any(), any(), any(), any(), any());
    }

    @Test
    void wrongPinIsGenericAndIncrementsFailureCounter() {
        AccessCredentialPresentationException error = assertThrows(AccessCredentialPresentationException.class,
                () -> service.verify(pinCommand("87654321")));

        assertEquals(422, error.getStatus().value());
        assertEquals("ACCESS_CREDENTIAL_REJECTED", error.getError());
        assertEquals(1, credential.getFailedAttempts());
        assertFalse(credential.isPinLockedAt(NOW));
    }

    @Test
    void fifthWrongPinLocksForFifteenMinutesAndDoesNotExceedFive() throws Exception {
        for (int i = 0; i < 4; i++) {
            credential.recordFailedPinAttempt(NOW, 5, Duration.ofMinutes(15));
        }
        assertThrows(AccessCredentialPresentationException.class,
                () -> service.verify(pinCommand("87654321")));
        assertEquals(5, credential.getFailedAttempts());
        assertEquals(NOW.plus(Duration.ofMinutes(15)), credential.getLockedUntil());

        assertThrows(AccessCredentialPresentationException.class,
                () -> service.verify(pinCommand("12345678")));
        assertEquals(5, credential.getFailedAttempts());
    }

    @Test
    void expiredLockoutStartsNewWindowAndCorrectPinClearsIt() throws Exception {
        setField(credential, "failedAttempts", 5);
        setField(credential, "lockedUntil", NOW.minusSeconds(1));

        assertThrows(AccessCredentialPresentationException.class,
                () -> service.verify(pinCommand("87654321")));
        assertEquals(1, credential.getFailedAttempts());

        setField(credential, "lockedUntil", NOW.minusSeconds(1));
        ResolvedAccessCredential result = service.verify(pinCommand("12345678"));
        assertEquals(PASS_ID, result.accessPassId());
        assertEquals(0, credential.getFailedAttempts());
        assertEquals(null, credential.getLockedUntil());
    }

    @Test
    void unknownIdentifierUsesDummyAndCreatesNoAccessAttempt() {
        when(repository.findByPropertyIdAndPublicIdentifierAndType(
                PROPERTY_ID, "unknown", AccessCredentialType.PIN)).thenReturn(Optional.empty());

        assertThrows(AccessCredentialPresentationException.class,
                () -> service.verify(new PresentCredentialCommand(PROPERTY_ID, POINT_ID,
                        AccessCredentialType.PIN, "unknown", "12345678", null, "req-unknown", "corr", 9L)));

        verify(repository, never()).findByPropertyIdAndIdForUpdate(any(), any());
    }

    @Test
    void revokedPinStillVerifiesBeforeGenericRejection() {
        credential.revoke(NOW, 9L, "ROTATED");

        assertThrows(AccessCredentialPresentationException.class,
                () -> service.verify(pinCommand("12345678")));
        verify(repository).findByPropertyIdAndIdForUpdate(PROPERTY_ID, 10L);
    }

    @Test
    void validQrResolvesPassWithoutUsingPinCounters() throws Exception {
        String token = new AccessCredentialSecretGenerator().generateQrToken();
        AccessCredential qr = AccessCredential.activeQr(PROPERTY_ID, PASS_ID, "public-qr",
                crypto.qrTokenDigest(token), 9L);
        setId(qr, 11L);
        when(repository.findByPropertyIdAndQrTokenHashAndType(
                PROPERTY_ID, crypto.qrTokenDigest(token), AccessCredentialType.QR)).thenReturn(Optional.of(qr));
        when(repository.findByPropertyIdAndIdForUpdate(PROPERTY_ID, 11L)).thenReturn(Optional.of(qr));

        ResolvedAccessCredential result = service.verify(new PresentCredentialCommand(PROPERTY_ID, POINT_ID,
                AccessCredentialType.QR, null, null, "casahost://access/v1/" + token,
                "req-qr", "corr", 9L));

        assertEquals(PASS_ID, result.accessPassId());
        assertEquals(0, qr.getFailedAttempts());
        assertEquals(null, qr.getLockedUntil());
    }

    @Test
    void revokedQrIsRejectedWithoutG2Resolution() throws Exception {
        String token = new AccessCredentialSecretGenerator().generateQrToken();
        AccessCredential qr = AccessCredential.activeQr(PROPERTY_ID, PASS_ID, "public-qr",
                crypto.qrTokenDigest(token), 9L);
        setId(qr, 12L);
        qr.revoke(NOW, 9L, "ROTATED");
        when(repository.findByPropertyIdAndQrTokenHashAndType(
                PROPERTY_ID, crypto.qrTokenDigest(token), AccessCredentialType.QR)).thenReturn(Optional.of(qr));
        when(repository.findByPropertyIdAndIdForUpdate(PROPERTY_ID, 12L)).thenReturn(Optional.of(qr));

        assertThrows(AccessCredentialPresentationException.class,
                () -> service.verify(new PresentCredentialCommand(PROPERTY_ID, POINT_ID,
                        AccessCredentialType.QR, null, null, token, "req-qr-revoked", "corr", 9L)));
        assertEquals(0, qr.getFailedAttempts());
        assertEquals(null, qr.getLockedUntil());
    }

    @Test
    void disabledPinFeatureRejectsBeforeCredentialLookup() {
        GuestAccessCredentialProperties disabled = new GuestAccessCredentialProperties();
        AccessCredentialCryptoService disabledCrypto = new AccessCredentialCryptoService(
                new BCryptPasswordEncoder(), disabled, new AccessCredentialSecretGenerator());
        PlatformTransactionManager txManager = mock(PlatformTransactionManager.class);
        when(txManager.getTransaction(any(TransactionDefinition.class)))
                .thenAnswer(invocation -> new SimpleTransactionStatus());
        AccessCredentialVerificationService disabledService = new AccessCredentialVerificationService(
                repository, disabledCrypto, disabled, audit, Clock.fixed(NOW, ZoneOffset.UTC), txManager);

        assertThrows(AccessCredentialPresentationException.class,
                () -> disabledService.verify(pinCommand("12345678")));
        verify(repository, never()).findByPropertyIdAndPublicIdentifierAndType(
                any(), any(), any());
    }

    @Test
    void malformedPinAndQrAreBadRequests() {
        CustomException pinError = assertThrows(CustomException.class,
                () -> service.verify(pinCommand("１２３４５６７８")));
        assertEquals(400, pinError.getStatus().value());

        PresentCredentialCommand qr = new PresentCredentialCommand(PROPERTY_ID, POINT_ID,
                AccessCredentialType.QR, null, null, "https://invalid", "req-qr", "corr", 9L);
        CustomException qrError = assertThrows(CustomException.class, () -> service.verify(qr));
        assertEquals(400, qrError.getStatus().value());
    }

    private PresentCredentialCommand pinCommand(String pin) {
        return new PresentCredentialCommand(PROPERTY_ID, POINT_ID, AccessCredentialType.PIN,
                "public-pin", pin, null, "req-" + pin, "corr", 9L);
    }

    private static void setId(AccessCredential credential, Long id) throws Exception {
        setField(credential, "id", id);
    }

    private static void setField(Object target, String fieldName, Object value) throws Exception {
        Field field = target.getClass().getDeclaredField(fieldName);
        field.setAccessible(true);
        field.set(target, value);
    }
}
