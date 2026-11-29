package com.casahost.backend.permissions.service;

import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.ml.data.PhysicalSource;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class DeviceAuthorizationSourceProjectionTest {
    @Mock ControllableDeviceRepository devices;
    @InjectMocks DeviceAuthorizationService authorization;

    @Test
    void commandProjectionPreservesSimulatorPhysicalSource() {
        Object[] row = {3L, "e2e-r144-light-a", "E2E Light A", "LIGHT", "ACTIVE",
                5L, 1L, 1L, "e2e-assistant-scene-controller-a", "ACTIVE", 1L,
                1L, "ONLINE", 1L, Instant.now(), true, "SIMULATOR"};
        when(devices.findOwnerCommandTarget(6L, 3L, "TURN_ON")).thenReturn(List.<Object[]>of(row));

        var context = authorization.resolveOwnerCommandContext(6L, 3L, "TURN_ON");

        assertEquals(PhysicalSource.SIMULATOR, context.controllerNode().getPhysicalSource());
        assertEquals(3L, context.device().getId());
        assertEquals(5L, context.device().getPropertyId());
    }
}
