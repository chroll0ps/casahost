package com.casahost.backend.guestaccess;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.guestaccess.entity.AccessPass;
import com.casahost.backend.guestaccess.entity.Guest;
import com.casahost.backend.guestaccess.entity.GuestStatus;
import com.casahost.backend.guestaccess.repository.AccessPassRepository;
import com.casahost.backend.guestaccess.repository.GuestRepository;
import com.casahost.backend.guestaccess.service.GuestAccessOwnerAuthorizationService;
import com.casahost.backend.guestaccess.service.GuestService;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.users.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class GuestArchiveServiceTest {

    private static final Instant NOW = Instant.parse("2026-01-10T00:00:00Z");
    private GuestRepository guestRepository;
    private AccessPassRepository passRepository;
    private SecurityAuditService auditService;
    private Guest guest;
    private AccessPass active;
    private AccessPass scheduled;
    private AccessPass expired;
    private AccessPass revoked;
    private GuestService service;

    @BeforeEach
    void setUp() {
        guestRepository = mock(GuestRepository.class);
        passRepository = mock(AccessPassRepository.class);
        auditService = mock(SecurityAuditService.class);
        GuestAccessOwnerAuthorizationService authorization = mock(GuestAccessOwnerAuthorizationService.class);
        UserRepository userRepository = mock(UserRepository.class);
        Property property = new Property();
        property.setId(4L);
        property.setTenantId("tenant-test");
        when(authorization.requireManagerProperty(7L, 4L)).thenReturn(property);
        guest = Guest.builder().id(1L).propertyId(4L).displayName("Guest").status(GuestStatus.ACTIVE).build();
        when(guestRepository.findByIdAndPropertyIdForUpdate(1L, 4L)).thenReturn(Optional.of(guest));
        when(guestRepository.saveAndFlush(any(Guest.class))).thenAnswer(invocation -> invocation.getArgument(0));
        active = pass(10L, NOW.minusSeconds(60), NOW.plusSeconds(3600));
        scheduled = pass(11L, NOW.plusSeconds(3600), NOW.plusSeconds(7200));
        expired = pass(12L, NOW.minusSeconds(7200), NOW.minusSeconds(3600));
        revoked = pass(13L, NOW.minusSeconds(60), NOW.plusSeconds(3600));
        revoked.setRevokedAt(NOW.minusSeconds(30));
        when(passRepository.findByPropertyIdAndGuestId(4L, 1L))
                .thenReturn(List.of(active, scheduled, expired, revoked));
        service = new GuestService(guestRepository, passRepository, userRepository, authorization,
                auditService, Clock.fixed(NOW, ZoneOffset.UTC));
    }

    @Test
    void archiveRevokesUsablePassesAndPreservesHistory() {
        service.archive(7L, 4L, 1L);

        assertEquals(GuestStatus.ARCHIVED, guest.getStatus());
        assertEquals(NOW, guest.getArchivedAt());
        assertEquals(NOW, active.getRevokedAt());
        assertEquals(NOW, scheduled.getRevokedAt());
        assertEquals("GUEST_ARCHIVED", active.getRevocationReason());
        assertNull(expired.getRevokedAt());
        assertEquals(NOW.minusSeconds(30), revoked.getRevokedAt());
        verify(passRepository).flush();
        verify(auditService).recordEvent(eq("GUEST_ARCHIVED"), eq(7L), any(), eq("tenant-test"),
                isNull(), isNull(), anyString(), eq("SUCCESS"), contains("guestId=1"));
    }

    @Test
    void archiveIsTransactionalAndPropertyScoped() throws NoSuchMethodException {
        assertTrue(GuestService.class.getMethod("archive", Long.class, Long.class, Long.class)
                .isAnnotationPresent(Transactional.class));
        service.archive(7L, 4L, 1L);
        verify(guestRepository).findByIdAndPropertyIdForUpdate(1L, 4L);
    }

    private AccessPass pass(Long id, Instant from, Instant until) {
        return AccessPass.builder().id(id).propertyId(4L).guestId(1L)
                .validFrom(from).validUntil(until).build();
    }
}
