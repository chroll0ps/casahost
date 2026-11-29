package com.casahost.backend.guestaccess;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.guestaccess.entity.AccessAttempt;
import com.casahost.backend.guestaccess.entity.AccessDecision;
import com.casahost.backend.guestaccess.entity.AccessPass;
import com.casahost.backend.guestaccess.entity.AccessPassStatus;
import com.casahost.backend.guestaccess.entity.AccessPoint;
import com.casahost.backend.guestaccess.entity.Guest;
import com.casahost.backend.guestaccess.entity.GuestStatus;
import com.casahost.backend.guestaccess.entity.PhysicalOutcome;
import com.casahost.backend.guestaccess.repository.AccessAttemptRepository;
import com.casahost.backend.guestaccess.repository.AccessPassRepository;
import com.casahost.backend.guestaccess.repository.AccessPointRepository;
import com.casahost.backend.guestaccess.repository.GuestRepository;
import com.casahost.backend.guestaccess.service.AccessAuthorizationResult;
import com.casahost.backend.guestaccess.service.AccessAuthorizationService;
import com.casahost.backend.guestaccess.service.AccessPassStatusResolver;
import com.casahost.backend.guestaccess.service.AccessRequestFingerprint;
import com.casahost.backend.guestaccess.service.AuthorizeAccessCommand;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.users.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.SimpleTransactionStatus;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.LinkedHashSet;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AccessAuthorizationServiceTest {

    private static final Instant NOW = Instant.parse("2026-02-01T12:00:00Z");
    private AccessAttemptRepository attemptRepository;
    private AccessPassRepository passRepository;
    private AccessPointRepository pointRepository;
    private GuestRepository guestRepository;
    private AccessPassStatusResolver statusResolver;
    private AccessAuthorizationService service;
    private AccessPass pass;
    private AccessPoint point;
    private Guest guest;

    @BeforeEach
    void setUp() {
        attemptRepository = mock(AccessAttemptRepository.class);
        passRepository = mock(AccessPassRepository.class);
        pointRepository = mock(AccessPointRepository.class);
        guestRepository = mock(GuestRepository.class);
        statusResolver = mock(AccessPassStatusResolver.class);
        SecurityAuditService audit = mock(SecurityAuditService.class);
        PropertyRepository propertyRepository = mock(PropertyRepository.class);
        UserRepository userRepository = mock(UserRepository.class);
        PlatformTransactionManager txManager = mock(PlatformTransactionManager.class);
        when(txManager.getTransaction(any(TransactionDefinition.class))).thenAnswer(i -> new SimpleTransactionStatus());

        service = new AccessAuthorizationService(attemptRepository, pointRepository, passRepository, guestRepository,
                statusResolver, new AccessRequestFingerprint(), audit, propertyRepository, userRepository,
                Clock.fixed(NOW, ZoneOffset.UTC), txManager);

        point = AccessPoint.builder().id(1L).propertyId(4L).deviceId(15L).active(true).build();
        guest = Guest.builder().id(3L).propertyId(4L).status(GuestStatus.ACTIVE).displayName("Guest").build();
        pass = AccessPass.builder().id(6L).propertyId(4L).guestId(3L)
                .validFrom(NOW.minusSeconds(60)).validUntil(NOW.plusSeconds(3600))
                .accessPointIds(new LinkedHashSet<>(java.util.Set.of(1L))).build();
        when(attemptRepository.findByPropertyIdAndAccessRequestIdForUpdate(4L, any(String.class)))
                .thenReturn(Optional.empty());
        when(pointRepository.findByIdAndPropertyIdForUpdate(1L, 4L)).thenReturn(Optional.of(point));
        when(passRepository.findByIdAndPropertyId(6L, 4L)).thenReturn(Optional.of(pass));
        when(passRepository.findByIdAndPropertyIdForUpdate(6L, 4L)).thenReturn(Optional.of(pass));
        when(guestRepository.findByIdAndPropertyIdForUpdate(3L, 4L)).thenReturn(Optional.of(guest));
        when(statusResolver.resolve(pass, NOW)).thenReturn(AccessPassStatus.ACTIVE);
        when(attemptRepository.saveAndFlush(any(AccessAttempt.class))).thenAnswer(invocation -> {
            AccessAttempt attempt = invocation.getArgument(0);
            attempt.setId(42L);
            return attempt;
        });
    }

    @Test
    void activeLimitedPassGrantsAndConsumesExactlyOneUse() {
        pass.setMaxUses(2L);
        AccessAuthorizationResult result = service.authorize(command("grant-1", 6L));

        assertEquals(AccessDecision.GRANTED, result.attempt().getDecision());
        assertEquals(1L, pass.getUsesConsumed());
        assertEquals(PhysicalOutcome.NOT_ATTEMPTED, result.attempt().getPhysicalOutcome());
        assertFalse(result.replayed());
    }

    @Test
    void unlimitedPassDoesNotMutateUsageCounter() {
        AccessAuthorizationResult result = service.authorize(command("unlimited-1", 6L));

        assertEquals(AccessDecision.GRANTED, result.attempt().getDecision());
        assertEquals(0L, pass.getUsesConsumed());
        verify(passRepository, never()).saveAndFlush(pass);
    }

    @Test
    void deniedStatusDoesNotConsumeUsage() {
        pass.setMaxUses(1L);
        when(statusResolver.resolve(pass, NOW)).thenReturn(AccessPassStatus.EXPIRED);

        AccessAuthorizationResult result = service.authorize(command("expired-1", 6L));

        assertEquals(AccessDecision.DENIED, result.attempt().getDecision());
        assertEquals("PASS_EXPIRED", result.attempt().getDenialReason().name());
        assertEquals(0L, pass.getUsesConsumed());
    }

    @Test
    void unknownPointIsNonLeakingNotFoundAndCreatesNoAttempt() {
        when(pointRepository.findByIdAndPropertyIdForUpdate(1L, 4L)).thenReturn(Optional.empty());

        CustomException exception = assertThrows(CustomException.class,
                () -> service.authorize(command("unknown-point", 6L)));

        assertEquals(HttpStatus.NOT_FOUND, exception.getStatus());
        assertEquals("ACCESS_POINT_NOT_FOUND", exception.getError());
        verify(attemptRepository, never()).saveAndFlush(any());
    }

    @Test
    void sameRequestIsReplayedWithoutSecondConsumption() {
        pass.setMaxUses(2L);
        AccessAuthorizationResult first = service.authorize(command("retry-1", 6L));
        when(attemptRepository.findByPropertyIdAndAccessRequestIdForUpdate(4L, "retry-1"))
                .thenReturn(Optional.of(first.attempt()));

        AccessAuthorizationResult retry = service.authorize(command("retry-1", 6L));

        assertTrue(retry.replayed());
        assertEquals(first.attempt().getId(), retry.attempt().getId());
        assertEquals(1L, pass.getUsesConsumed());
    }

    @Test
    void requestIdPayloadMismatchIsConflict() {
        AccessAttempt prior = AccessAttempt.builder().id(50L).propertyId(4L).accessPointId(1L)
                .accessPassId(6L).accessRequestId("conflict-1")
                .requestFingerprint(new AccessRequestFingerprint().sha256(4L, 1L, 6L))
                .decision(AccessDecision.GRANTED).physicalOutcome(PhysicalOutcome.NOT_ATTEMPTED)
                .attemptedAt(NOW).build();
        when(attemptRepository.findByPropertyIdAndAccessRequestIdForUpdate(4L, "conflict-1"))
                .thenReturn(Optional.of(prior));

        CustomException exception = assertThrows(CustomException.class,
                () -> service.authorize(command("conflict-1", 7L)));

        assertEquals(HttpStatus.CONFLICT, exception.getStatus());
        assertEquals("IDEMPOTENCY_CONFLICT", exception.getError());
    }

    private AuthorizeAccessCommand command(String requestId, Long passId) {
        return new AuthorizeAccessCommand(4L, 1L, passId, requestId, "corr-1", 7L);
    }
}
