package com.casahost.backend.guestaccess;

import com.casahost.backend.guestaccess.entity.AccessAttempt;
import com.casahost.backend.guestaccess.entity.AccessDecision;
import com.casahost.backend.guestaccess.entity.PhysicalOutcome;
import com.casahost.backend.guestaccess.repository.AccessAttemptRepository;
import com.casahost.backend.guestaccess.repository.AccessPointRepository;
import com.casahost.backend.guestaccess.repository.GuestRepository;
import com.casahost.backend.guestaccess.service.GuestAccessOwnerAuthorizationService;
import com.casahost.backend.guestaccess.service.OwnerAccessAttemptService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class OwnerAccessAttemptServiceTest {

    private AccessAttemptRepository repository;
    private GuestAccessOwnerAuthorizationService authorization;
    private OwnerAccessAttemptService service;

    @BeforeEach
    void setUp() {
        repository = mock(AccessAttemptRepository.class);
        authorization = mock(GuestAccessOwnerAuthorizationService.class);
        service = new OwnerAccessAttemptService(repository, authorization,
                mock(GuestRepository.class), mock(AccessPointRepository.class));
    }

    @Test
    void listIsPropertyScopedAndDoesNotExposeFingerprint() {
        AccessAttempt attempt = AccessAttempt.builder().id(8L).propertyId(4L).accessPointId(1L)
                .accessPassId(6L).guestId(3L).accessRequestId("owner-history")
                .requestFingerprint("secret-hash").attemptedAt(Instant.parse("2026-02-01T12:00:00Z"))
                .decision(AccessDecision.GRANTED).physicalOutcome(PhysicalOutcome.NOT_ATTEMPTED).build();
        when(repository.findAll(any(Specification.class), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(attempt)));

        var page = service.list(7L, 4L, AccessDecision.GRANTED, null, null, null,
                null, null, 0, 20);

        verify(authorization).requireManagerProperty(7L, 4L);
        assertEquals(1, page.getTotalElements());
        assertEquals(8L, page.getContent().get(0).getId());
        assertFalse(page.getContent().get(0).toString().contains("secret-hash"));
    }

    @Test
    void detailIsPropertyScopedAndContainsOnlySafeCorrelationFields() {
        AccessAttempt attempt = AccessAttempt.builder().id(8L).propertyId(4L).accessPointId(1L)
                .accessPassId(6L).accessRequestId("owner-history")
                .requestFingerprint("secret-hash").attemptedAt(Instant.parse("2026-02-01T12:00:00Z"))
                .decision(AccessDecision.DENIED).physicalOutcome(PhysicalOutcome.NOT_ATTEMPTED).build();
        when(repository.findByIdAndPropertyId(8L, 4L)).thenReturn(Optional.of(attempt));

        var response = service.get(7L, 4L, 8L);

        assertEquals(8L, response.getId());
        assertEquals("owner-history", response.getAccessRequestId());
        assertTrue(response.toString().contains("owner-history"));
        assertFalse(response.toString().contains("secret-hash"));
    }
}
