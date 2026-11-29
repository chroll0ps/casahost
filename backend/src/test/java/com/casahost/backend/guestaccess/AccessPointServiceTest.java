package com.casahost.backend.guestaccess;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.DeviceCapabilityRepository;
import com.casahost.backend.devices.service.DeviceCapabilityValidationService;
import com.casahost.backend.guestaccess.dto.CreateAccessPointRequest;
import com.casahost.backend.guestaccess.dto.UpdateAccessPointRequest;
import com.casahost.backend.guestaccess.entity.AccessPoint;
import com.casahost.backend.guestaccess.service.AccessPointService;
import com.casahost.backend.guestaccess.service.GuestAccessOwnerAuthorizationService;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.rooms.repository.RoomRepository;
import com.casahost.backend.users.repository.UserRepository;
import com.casahost.backend.guestaccess.dto.AccessPointDetailResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.*;

class AccessPointServiceTest {

    private AccessPointService service;
    private AccessPointRepositoryFacade repositories;
    private AccessPoint point;

    @BeforeEach
    void setUp() {
        repositories = new AccessPointRepositoryFacade();
        when(repositories.authorization.requireManagerProperty(anyLong(), anyLong())).thenReturn(property());
        when(repositories.deviceRepository.findByIdAndPropertyId(20L, 4L)).thenReturn(Optional.of(device()));
        when(repositories.capabilityRepository.findByControllableDeviceIdAndCapabilityCode(20L, CapabilityCode.UNLOCK))
                .thenReturn(Optional.of(mock(com.casahost.backend.devices.entity.DeviceCapability.class)));
        when(repositories.accessPointRepository.saveAndFlush(any(AccessPoint.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));
        service = new AccessPointService(
                repositories.accessPointRepository,
                repositories.deviceRepository,
                repositories.capabilityRepository,
                repositories.capabilityValidationService,
                repositories.roomRepository,
                repositories.authorization,
                repositories.userRepository,
                repositories.auditService);
        point = AccessPoint.builder().id(10L).propertyId(4L).deviceId(20L)
                .displayName("Front Door").active(true).build();
        when(repositories.accessPointRepository.findByIdAndPropertyId(10L, 4L)).thenReturn(Optional.of(point));
    }

    @Test
    void oneStableAccessPointIdentityPerDevice() {
        when(repositories.accessPointRepository.existsByDeviceId(20L)).thenReturn(false, true);
        AccessPointDetailResponse created = service.create(7L, 4L,
                new CreateAccessPointRequest("Front Door", null, 20L));
        assertNotNull(created);

        CustomException duplicate = assertThrows(CustomException.class,
                () -> service.create(7L, 4L, new CreateAccessPointRequest("Second", null, 20L)));
        assertEquals("ACCESS_POINT_DEVICE_IN_USE", duplicate.getError());
    }

    @Test
    void deactivateReactivateAndRenamePreserveTheSameRow() {
        when(repositories.accessPointRepository.existsByDeviceIdAndIdNot(20L, 10L)).thenReturn(false);

        service.setActive(7L, 4L, 10L, false);
        assertEquals(false, point.isActive());

        service.setActive(7L, 4L, 10L, true);
        assertEquals(true, point.isActive());

        service.update(7L, 4L, 10L, new UpdateAccessPointRequest("Renamed Door", null, 20L));
        assertEquals("Renamed Door", point.getDisplayName());
        assertEquals(10L, point.getId());
    }

    private Property property() {
        Property property = new Property();
        property.setId(4L);
        property.setTenantId("tenant-test");
        return property;
    }

    private ControllableDevice device() {
        return ControllableDevice.builder().id(20L).propertyId(4L)
                .deviceType(DeviceType.DOOR_LOCK).configurationStatus(ConfigurationStatus.ACTIVE)
                .deviceKey("door-20").displayName("Front Lock").build();
    }

    private static class AccessPointRepositoryFacade {
        private final com.casahost.backend.guestaccess.repository.AccessPointRepository accessPointRepository = mock(com.casahost.backend.guestaccess.repository.AccessPointRepository.class);
        private final ControllableDeviceRepository deviceRepository = mock(ControllableDeviceRepository.class);
        private final DeviceCapabilityRepository capabilityRepository = mock(DeviceCapabilityRepository.class);
        private final DeviceCapabilityValidationService capabilityValidationService = mock(DeviceCapabilityValidationService.class);
        private final RoomRepository roomRepository = mock(RoomRepository.class);
        private final GuestAccessOwnerAuthorizationService authorization = mock(GuestAccessOwnerAuthorizationService.class);
        private final UserRepository userRepository = mock(UserRepository.class);
        private final SecurityAuditService auditService = mock(SecurityAuditService.class);
    }
}
