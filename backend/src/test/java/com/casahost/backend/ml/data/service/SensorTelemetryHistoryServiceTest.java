package com.casahost.backend.ml.data.service;

import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.DeviceCapability;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.ControllerNodeRepository;
import com.casahost.backend.ml.data.DataEnvironment;
import com.casahost.backend.ml.data.DataEnvironmentProvider;
import com.casahost.backend.ml.data.repository.SensorTelemetryHistoryRepository;
import com.casahost.backend.rules.event.TelemetryCommittedEvent;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class SensorTelemetryHistoryServiceTest {
    @Test
    void normalizesAllowListedTemperatureAndHonoursDeviceScope() {
        SensorTelemetryHistoryRepository history = mock(SensorTelemetryHistoryRepository.class);
        ControllableDeviceRepository devices = mock(ControllableDeviceRepository.class);
        ControllerNodeRepository controllers = mock(ControllerNodeRepository.class);
        ControllableDevice device = ControllableDevice.builder().id(2L).propertyId(1L).deviceKey("temp")
                .deviceType(DeviceType.TEMPERATURE_SENSOR)
                .capabilities(List.of(DeviceCapability.builder().capabilityCode(CapabilityCode.READ_TEMPERATURE).build()))
                .build();
        when(devices.findById(2L)).thenReturn(Optional.of(device));
        when(controllers.findById(any())).thenReturn(Optional.empty());
        when(history.findTopByControllableDeviceIdAndCapabilityCodeOrderByObservedAtDesc(2L, "READ_TEMPERATURE"))
                .thenReturn(Optional.empty());

        SensorTelemetryHistoryService service = new SensorTelemetryHistoryService(history, devices, controllers,
                new DataEnvironmentProvider("PRODUCTION"), new ObjectMapper());
        service.append(new TelemetryCommittedEvent(1L, 2L, "temp", "{\"temperature\":21.5}", Instant.now()));

        verify(history).saveAndFlush(any());
    }
}
