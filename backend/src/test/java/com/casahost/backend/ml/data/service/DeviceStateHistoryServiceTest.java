package com.casahost.backend.ml.data.service;

import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.ControllerNode;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.ControllerNodeRepository;
import com.casahost.backend.execution.event.DeviceStateCommittedEvent;
import com.casahost.backend.ml.data.DataEnvironmentProvider;
import com.casahost.backend.ml.data.PhysicalSource;
import com.casahost.backend.ml.data.entity.DeviceStateHistory;
import com.casahost.backend.ml.data.repository.DeviceStateHistoryRepository;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.Optional;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class DeviceStateHistoryServiceTest {
    @Test
    void appendsOnlyChangedStateWithinDevicePropertyScope() {
        DeviceStateHistoryRepository history = mock(DeviceStateHistoryRepository.class);
        ControllableDeviceRepository devices = mock(ControllableDeviceRepository.class);
        ControllerNodeRepository controllers = mock(ControllerNodeRepository.class);
        ControllableDevice device = ControllableDevice.builder()
                .id(2L).propertyId(1L).roomId(3L).deviceKey("light")
                .deviceType(DeviceType.LIGHT).build();
        when(devices.findById(2L)).thenReturn(Optional.of(device));
        when(controllers.findById(5L)).thenReturn(Optional.of(ControllerNode.builder()
                .id(5L).propertyId(1L).physicalSource(PhysicalSource.REAL_CONTROLLER).build()));

        DeviceStateHistoryService service = new DeviceStateHistoryService(history, controllers, devices,
                new DataEnvironmentProvider("PRODUCTION"));
        Instant committedAt = Instant.parse("2026-01-01T18:00:00Z");
        service.append(new DeviceStateCommittedEvent(
                1L, 3L, 2L, "light", 5L, "ctrl", "{\"power\":\"OFF\"}",
                "{\"power\":\"ON\"}", 1L, true, "{\"state\":{\"power\":\"ON\"}}",
                committedAt));

        verify(history).saveAndFlush(any(DeviceStateHistory.class));
        DeviceStateHistory row = capture(history);
        org.junit.jupiter.api.Assertions.assertEquals(1L, row.getPropertyId());
        org.junit.jupiter.api.Assertions.assertEquals(PhysicalSource.REAL_CONTROLLER, row.getPhysicalSource());
        org.junit.jupiter.api.Assertions.assertEquals("PRODUCTION", row.getDataEnvironment().name());
    }

    @Test
    void rejectsCrossPropertyStateWithoutWritingHistory() {
        DeviceStateHistoryRepository history = mock(DeviceStateHistoryRepository.class);
        ControllableDeviceRepository devices = mock(ControllableDeviceRepository.class);
        ControllerNodeRepository controllers = mock(ControllerNodeRepository.class);
        when(devices.findById(2L)).thenReturn(Optional.of(ControllableDevice.builder()
                .id(2L).propertyId(9L).roomId(3L).deviceKey("light").deviceType(DeviceType.LIGHT).build()));

        DeviceStateHistoryService service = new DeviceStateHistoryService(history, controllers, devices,
                new DataEnvironmentProvider("PRODUCTION"));
        service.append(new DeviceStateCommittedEvent(
                1L, 3L, 2L, "light", null, null, "{}", "{\"power\":\"ON\"}",
                1L, true, "{\"state\":{\"power\":\"ON\"}}", Instant.now()));

        verify(history, never()).saveAndFlush(any());
    }

    @Test
    void doesNotPersistUnchangedObservation() {
        DeviceStateHistoryRepository history = mock(DeviceStateHistoryRepository.class);
        ControllableDeviceRepository devices = mock(ControllableDeviceRepository.class);
        ControllerNodeRepository controllers = mock(ControllerNodeRepository.class);
        DeviceStateHistoryService service = new DeviceStateHistoryService(history, controllers, devices,
                new DataEnvironmentProvider("PRODUCTION"));

        service.append(new DeviceStateCommittedEvent(
                1L, 3L, 2L, "light", null, null, "{}", "{\"power\":\"ON\"}",
                1L, false, "{\"state\":{\"power\":\"ON\"}}", Instant.now()));

        verifyNoInteractions(history, devices, controllers);
    }

    @SuppressWarnings("unchecked")
    private static DeviceStateHistory capture(DeviceStateHistoryRepository history) {
        var captor = org.mockito.ArgumentCaptor.forClass(DeviceStateHistory.class);
        verify(history).saveAndFlush(captor.capture());
        return captor.getValue();
    }
}
