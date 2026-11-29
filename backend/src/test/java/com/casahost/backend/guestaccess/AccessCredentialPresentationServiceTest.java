package com.casahost.backend.guestaccess;

import com.casahost.backend.guestaccess.entity.AccessAttempt;
import com.casahost.backend.guestaccess.entity.AccessCredentialType;
import com.casahost.backend.guestaccess.entity.AccessDecision;
import com.casahost.backend.guestaccess.entity.PhysicalOutcome;
import com.casahost.backend.guestaccess.service.AccessAuthorizationResult;
import com.casahost.backend.guestaccess.service.AccessAuthorizationService;
import com.casahost.backend.guestaccess.service.AccessCredentialPresentationService;
import com.casahost.backend.guestaccess.service.AccessCredentialVerificationService;
import com.casahost.backend.guestaccess.service.PresentCredentialCommand;
import com.casahost.backend.guestaccess.service.ResolvedAccessCredential;
import org.junit.jupiter.api.Test;

import java.time.Instant;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.never;
import static org.junit.jupiter.api.Assertions.assertThrows;
import com.casahost.backend.guestaccess.service.AccessCredentialPresentationException;

class AccessCredentialPresentationServiceTest {

    @Test
    void delegatesResolvedPassToFrozenG2WithoutChangingRequestIdentity() {
        AccessCredentialVerificationService verification = mock(AccessCredentialVerificationService.class);
        AccessAuthorizationService authorization = mock(AccessAuthorizationService.class);
        AccessCredentialPresentationService service =
                new AccessCredentialPresentationService(verification, authorization);
        PresentCredentialCommand command = new PresentCredentialCommand(4L, 1L, AccessCredentialType.QR,
                null, null, "opaque-token", "request-1", "corr-1", 9L);
        when(verification.verify(command)).thenReturn(new ResolvedAccessCredential(22L,
                AccessCredentialType.QR, 6L));
        AccessAttempt attempt = AccessAttempt.builder().id(42L).accessRequestId("request-1")
                .decision(AccessDecision.GRANTED).physicalOutcome(PhysicalOutcome.NOT_ATTEMPTED)
                .attemptedAt(Instant.parse("2026-09-06T12:00:00Z")).build();
        when(authorization.authorize(anyCommand())).thenReturn(new AccessAuthorizationResult(attempt, false));

        var response = service.present(command);

        assertEquals(42L, response.getAttemptId());
        verify(authorization).authorize(org.mockito.ArgumentMatchers.argThat(g2 ->
                g2.propertyId().equals(4L)
                        && g2.accessPointId().equals(1L)
                        && g2.accessPassId().equals(6L)
                        && g2.accessRequestId().equals("request-1")
                        && g2.correlationId().equals("corr-1")
                        && g2.requesterUserId().equals(9L)));
    }

    @Test
    void rejectedCredentialNeverInvokesG2() {
        AccessCredentialVerificationService verification = mock(AccessCredentialVerificationService.class);
        AccessAuthorizationService authorization = mock(AccessAuthorizationService.class);
        AccessCredentialPresentationService service =
                new AccessCredentialPresentationService(verification, authorization);
        PresentCredentialCommand command = new PresentCredentialCommand(4L, 1L, AccessCredentialType.PIN,
                "public", "12345678", null, "request-rejected", "corr", 9L);
        when(verification.verify(command)).thenThrow(new AccessCredentialPresentationException());

        assertThrows(AccessCredentialPresentationException.class, () -> service.present(command));
        verify(authorization, never()).authorize(anyCommand());
    }

    private static com.casahost.backend.guestaccess.service.AuthorizeAccessCommand anyCommand() {
        return org.mockito.ArgumentMatchers.any(com.casahost.backend.guestaccess.service.AuthorizeAccessCommand.class);
    }
}
