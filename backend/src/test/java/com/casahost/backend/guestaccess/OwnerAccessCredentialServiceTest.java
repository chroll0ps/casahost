package com.casahost.backend.guestaccess;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.guestaccess.dto.AccessCredentialPinSecretResponse;
import com.casahost.backend.guestaccess.entity.AccessCredential;
import com.casahost.backend.guestaccess.entity.AccessCredentialType;
import com.casahost.backend.guestaccess.entity.AccessPass;
import com.casahost.backend.guestaccess.entity.Guest;
import com.casahost.backend.guestaccess.entity.GuestStatus;
import com.casahost.backend.guestaccess.repository.AccessCredentialRepository;
import com.casahost.backend.guestaccess.repository.AccessPassRepository;
import com.casahost.backend.guestaccess.repository.GuestRepository;
import com.casahost.backend.guestaccess.service.AccessCredentialCryptoService;
import com.casahost.backend.guestaccess.service.AccessCredentialSecretGenerator;
import com.casahost.backend.guestaccess.service.AccessPassStatusResolver;
import com.casahost.backend.guestaccess.service.GuestAccessOwnerAuthorizationService;
import com.casahost.backend.guestaccess.service.OwnerAccessCredentialService;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.users.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class OwnerAccessCredentialServiceTest {

    private final AccessPassRepository passRepository = mock(AccessPassRepository.class);
    private final AccessCredentialRepository credentialRepository = mock(AccessCredentialRepository.class);
    private final GuestRepository guestRepository = mock(GuestRepository.class);
    private final GuestAccessOwnerAuthorizationService authorization = mock(GuestAccessOwnerAuthorizationService.class);
    private final AccessCredentialSecretGenerator generator = mock(AccessCredentialSecretGenerator.class);
    private final AccessCredentialCryptoService crypto = mock(AccessCredentialCryptoService.class);
    private final SecurityAuditService audit = mock(SecurityAuditService.class);
    private final UserRepository userRepository = mock(UserRepository.class);
    private final Clock clock = Clock.fixed(Instant.parse("2026-09-06T12:00:00Z"), ZoneOffset.UTC);
    private OwnerAccessCredentialService service;
    private Property property;
    private Guest guest;
    private AccessPass pass;

    @BeforeEach
    void setUp() {
        service = new OwnerAccessCredentialService(passRepository, credentialRepository, guestRepository,
                authorization, new AccessPassStatusResolver(), generator, crypto, audit, userRepository, clock);
        property = Property.builder().id(4L).tenantId("tenant").build();
        guest = Guest.builder().id(9L).propertyId(4L).displayName("Guest").status(GuestStatus.ACTIVE).build();
        pass = AccessPass.builder().id(6L).propertyId(4L).guestId(9L)
                .validFrom(Instant.parse("2026-09-06T11:00:00Z"))
                .validUntil(Instant.parse("2026-09-06T13:00:00Z"))
                .usesConsumed(0L).build();
        when(authorization.requireManagerProperty(7L, 4L)).thenReturn(property);
        when(passRepository.findByIdAndPropertyIdForUpdate(6L, 4L)).thenReturn(Optional.of(pass));
        when(passRepository.findByIdAndPropertyId(6L, 4L)).thenReturn(Optional.of(pass));
        when(guestRepository.findByIdAndPropertyId(9L, 4L)).thenReturn(Optional.of(guest));
        when(credentialRepository.findActiveByPropertyIdAndAccessPassIdAndTypeForUpdate(
                eq(4L), eq(6L), any(AccessCredentialType.class))).thenReturn(Optional.empty());
        when(credentialRepository.saveAndFlush(any(AccessCredential.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));
        when(credentialRepository.save(any(AccessCredential.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));
        when(generator.generatePin()).thenReturn("00112233");
        when(generator.generatePublicIdentifier()).thenReturn("public-credential");
        when(crypto.hashPin("00112233")).thenReturn("bcrypt-hash");
        when(userRepository.findById(7L)).thenReturn(Optional.empty());
    }

    @Test
    void createPinReturnsSecretOnlyFromCreationPathAndPersistsHashMaterial() {
        AccessCredentialPinSecretResponse response = service.createPin(7L, 4L, 6L, "corr-1");

        assertEquals("00112233", response.getOneTimePin());
        assertEquals(AccessCredentialType.PIN, response.getType());
        verify(crypto).hashPin("00112233");
        verify(credentialRepository).saveAndFlush(any(AccessCredential.class));
    }

    @Test
    void createQrReturnsCanonicalPresentationAndPersistsOnlyDigest() {
        when(generator.generateQrToken()).thenReturn("a".repeat(43));
        when(generator.generatePublicIdentifier()).thenReturn("public-qr");
        when(crypto.qrTokenDigest("a".repeat(43))).thenReturn("d".repeat(64));

        var response = service.createQr(7L, 4L, 6L, "corr-qr");

        assertEquals(AccessCredentialType.QR, response.getType());
        assertEquals("casahost://access/v1/" + "a".repeat(43), response.getQrPresentation());
        verify(crypto).qrTokenDigest("a".repeat(43));
        verify(credentialRepository).saveAndFlush(any(AccessCredential.class));
    }

    @Test
    void secondActiveCredentialIsRejectedWithoutCreatingAnotherRow() {
        AccessCredential existing = AccessCredential.activePin(4L, 6L, "existing", "hash", 7L);
        when(credentialRepository.findActiveByPropertyIdAndAccessPassIdAndTypeForUpdate(
                4L, 6L, AccessCredentialType.PIN)).thenReturn(Optional.of(existing));

        CustomException error = assertThrows(CustomException.class,
                () -> service.createPin(7L, 4L, 6L, "corr-2"));

        assertEquals("ACTIVE_CREDENTIAL_ALREADY_EXISTS", error.getError());
        verify(credentialRepository, never()).saveAndFlush(any(AccessCredential.class));
    }

    @Test
    void revokeIsIdempotentAndDoesNotOverwriteOriginalMetadata() {
        AccessCredential credential = AccessCredential.activePin(4L, 6L, "existing", "hash", 7L);
        when(credentialRepository.findByPropertyIdAndAccessPassIdAndIdForUpdate(4L, 6L, 11L))
                .thenReturn(Optional.of(credential));
        service.revoke(7L, 4L, 6L, 11L, "first reason", "corr-3");
        Instant originalTime = credential.getRevokedAt();

        service.revoke(7L, 4L, 6L, 11L, "different reason", "corr-4");

        assertEquals("first reason", credential.getRevocationReason());
        assertEquals(originalTime, credential.getRevokedAt());
        verify(credentialRepository).saveAndFlush(credential);
        verify(audit).recordEvent(eq("ACCESS_CREDENTIAL_REVOKED"), eq(7L), any(), any(), any(), any(),
                eq("corr-3"), eq("SUCCESS"), anyString());
    }

    @Test
    void rotationFlushesRevocationBeforeReplacementInsert() {
        AccessCredential oldCredential = AccessCredential.activePin(4L, 6L, "old", "old-hash", 7L);
        when(credentialRepository.findByPropertyIdAndAccessPassIdAndIdForUpdate(4L, 6L, 12L))
                .thenReturn(Optional.of(oldCredential));
        when(generator.generatePublicIdentifier()).thenReturn("new-public");
        when(generator.generatePin()).thenReturn("44556677");
        when(crypto.hashPin("44556677")).thenReturn("new-hash");

        Object result = service.rotate(7L, 4L, 6L, 12L, "corr-5");

        assertEquals("44556677", ((AccessCredentialPinSecretResponse) result).getOneTimePin());
        assertEquals(com.casahost.backend.guestaccess.entity.AccessCredentialStatus.REVOKED, oldCredential.getStatus());
        InOrder order = inOrder(credentialRepository);
        order.verify(credentialRepository).save(oldCredential);
        order.verify(credentialRepository).flush();
        order.verify(credentialRepository).saveAndFlush(any(AccessCredential.class));
    }
}
