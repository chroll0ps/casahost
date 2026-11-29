package com.casahost.backend.guestaccess;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.guestaccess.dto.CreateAccessPassRequest;
import com.casahost.backend.guestaccess.repository.AccessPassRepository;
import com.casahost.backend.guestaccess.repository.AccessPointRepository;
import com.casahost.backend.guestaccess.repository.GuestRepository;
import com.casahost.backend.guestaccess.service.AccessPassService;
import com.casahost.backend.guestaccess.service.AccessPassStatusResolver;
import com.casahost.backend.guestaccess.service.GuestAccessOwnerAuthorizationService;
import com.casahost.backend.guestaccess.entity.Guest;
import com.casahost.backend.guestaccess.entity.GuestStatus;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.users.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.*;

class AccessPassServiceValidationTest {

    private AccessPassRepository passRepository;
    private AccessPointRepository pointRepository;
    private GuestRepository guestRepository;
    private GuestAccessOwnerAuthorizationService authorization;
    private AccessPassService service;

    @BeforeEach
    void setUp() {
        passRepository = mock(AccessPassRepository.class);
        pointRepository = mock(AccessPointRepository.class);
        guestRepository = mock(GuestRepository.class);
        authorization = mock(GuestAccessOwnerAuthorizationService.class);
        service = new AccessPassService(
                passRepository,
                pointRepository,
                guestRepository,
                mock(UserRepository.class),
                authorization,
                new AccessPassStatusResolver(),
                mock(SecurityAuditService.class),
                Clock.fixed(Instant.parse("2026-01-01T00:00:00Z"), ZoneOffset.UTC));
        Property property = new Property();
        property.setId(4L);
        property.setTenantId("tenant-test");
        when(authorization.requireManagerProperty(anyLong(), anyLong())).thenReturn(property);
        Guest guest = Guest.builder().id(1L).propertyId(4L).status(GuestStatus.ACTIVE).displayName("Guest").build();
        when(guestRepository.findByIdAndPropertyId(anyLong(), anyLong())).thenReturn(Optional.of(guest));
    }

    @Test
    void emptyScopeIsRejectedBeforePersistence() {
        CreateAccessPassRequest request = new CreateAccessPassRequest(
                1L,
                Instant.parse("2026-01-01T00:00:00Z"),
                Instant.parse("2026-01-02T00:00:00Z"),
                null,
                List.of());

        CustomException ex = assertThrows(CustomException.class,
                () -> service.create(7L, 4L, request));

        assertEquals("ACCESS_PASS_SCOPE_REQUIRED", ex.getError());
        verifyNoInteractions(passRepository, pointRepository);
    }

    @Test
    void invalidValidityIsRejectedBeforeScopeLookup() {
        CreateAccessPassRequest request = new CreateAccessPassRequest(
                1L,
                Instant.parse("2026-01-02T00:00:00Z"),
                Instant.parse("2026-01-01T00:00:00Z"),
                null,
                List.of(10L));

        CustomException ex = assertThrows(CustomException.class,
                () -> service.create(7L, 4L, request));

        assertEquals("INVALID_ACCESS_PASS_VALIDITY", ex.getError());
        verifyNoInteractions(pointRepository, passRepository);
    }
}
