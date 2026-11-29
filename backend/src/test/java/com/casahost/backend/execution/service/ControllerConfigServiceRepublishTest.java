package com.casahost.backend.execution.service;

import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.ControllerNode;
import com.casahost.backend.devices.entity.ControllerStatus;
import com.casahost.backend.devices.entity.DeviceCapability;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.ControllerNodeRepository;
import com.casahost.backend.devices.repository.DeviceCapabilityRepository;
import com.casahost.backend.devices.service.MqttService;
import com.casahost.backend.execution.entity.BindingType;
import com.casahost.backend.execution.entity.DeviceControllerBinding;
import com.casahost.backend.execution.repository.ControllerOperationalStateRepository;
import com.casahost.backend.execution.repository.DeviceControllerBindingRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ControllerConfigServiceRepublishTest {

    @Mock
    private ControllerNodeRepository controllerNodeRepository;
    @Mock
    private ControllableDeviceRepository controllableDeviceRepository;
    @Mock
    private DeviceCapabilityRepository deviceCapabilityRepository;
    @Mock
    private DeviceControllerBindingRepository deviceControllerBindingRepository;
    @Mock
    private ControllerOperationalStateRepository controllerOperationalStateRepository;
    @Mock
    private MqttService mqttService;

    @Test
    void republishesCurrentVersionWithoutSavingOrIncrementingIt() throws Exception {
        ControllerNode node = ControllerNode.builder()
                .id(5L)
                .controllerKey("ctrl_kitchen")
                .name("Kitchen")
                .propertyId(4L)
                .configurationVersion(8L)
                .status(ControllerStatus.ACTIVE)
                .build();
        ControllableDevice light = ControllableDevice.builder()
                .id(13L)
                .deviceKey("dev_light")
                .displayName("Light")
                .deviceType(DeviceType.LIGHT)
                .controllerNodeId(5L)
                .build();
        DeviceCapability turnOn = DeviceCapability.builder()
                .id(1L)
                .controllableDevice(light)
                .capabilityCode(CapabilityCode.TURN_ON)
                .build();
        DeviceControllerBinding binding = DeviceControllerBinding.builder()
                .controllableDeviceId(13L)
                .bindingType(BindingType.RELAY)
                .bindingConfig("{\"channel\":3}")
                .build();

        when(controllerNodeRepository.findById(5L)).thenReturn(Optional.of(node));
        when(controllableDeviceRepository.findByControllerNodeId(5L)).thenReturn(List.of(light));
        when(deviceCapabilityRepository.findAllByControllableDeviceIdIn(eq(List.of(13L))))
                .thenReturn(List.of(turnOn));
        when(deviceControllerBindingRepository.findByControllableDeviceIdIn(eq(List.of(13L))))
                .thenReturn(List.of(binding));
        when(mqttService.publishRetainedMessage(anyString(), anyString())).thenReturn(true);

        ControllerConfigService service = new ControllerConfigService(
                controllerNodeRepository,
                controllableDeviceRepository,
                deviceCapabilityRepository,
                deviceControllerBindingRepository,
                controllerOperationalStateRepository,
                mqttService,
                new ObjectMapper());

        var result = service.republishCurrentConfig(5L);

        assertEquals(5L, result.getControllerNodeId());
        assertEquals("ctrl_kitchen", result.getControllerKey());
        assertEquals(8L, result.getConfigurationVersion());
        assertTrue(result.isPublished());
        assertEquals(8L, node.getConfigurationVersion());
        verify(controllerNodeRepository, never()).save(node);

        ArgumentCaptor<String> payloadCaptor = ArgumentCaptor.forClass(String.class);
        verify(mqttService).publishRetainedMessage(
                eq("casahost/v1/controllers/ctrl_kitchen/config"),
                payloadCaptor.capture());
        JsonNode payload = new ObjectMapper().readTree(payloadCaptor.getValue());
        assertEquals(8L, payload.get("configurationVersion").asLong());
        assertEquals(1, payload.get("devices").size());
    }

    @Test
    void republishesAllActiveControllersWithoutChangingVersionsOrAckState() {
        ControllerNode first = ControllerNode.builder()
                .id(5L)
                .controllerKey("ctrl_kitchen")
                .name("Kitchen")
                .propertyId(4L)
                .configurationVersion(8L)
                .status(ControllerStatus.ACTIVE)
                .build();
        ControllerNode second = ControllerNode.builder()
                .id(6L)
                .controllerKey("ctrl_bedroom")
                .name("Bedroom")
                .propertyId(4L)
                .configurationVersion(3L)
                .status(ControllerStatus.ACTIVE)
                .build();

        when(controllerNodeRepository.findByStatus(ControllerStatus.ACTIVE))
                .thenReturn(List.of(first, second));
        when(controllableDeviceRepository.findByControllerNodeId(anyLong()))
                .thenReturn(List.of());
        when(mqttService.publishRetainedMessage(anyString(), anyString())).thenReturn(true);

        ControllerConfigService service = new ControllerConfigService(
                controllerNodeRepository,
                controllableDeviceRepository,
                deviceCapabilityRepository,
                deviceControllerBindingRepository,
                controllerOperationalStateRepository,
                mqttService,
                new ObjectMapper());

        service.republishCurrentConfigurations();

        verify(mqttService).publishRetainedMessage(
                eq("casahost/v1/controllers/ctrl_kitchen/config"), anyString());
        verify(mqttService).publishRetainedMessage(
                eq("casahost/v1/controllers/ctrl_bedroom/config"), anyString());
        verify(mqttService, times(2)).publishRetainedMessage(anyString(), anyString());
        verify(controllerNodeRepository, never()).save(any());
        verify(controllerOperationalStateRepository, never()).save(any());
        assertEquals(8L, first.getConfigurationVersion());
        assertEquals(3L, second.getConfigurationVersion());
    }

    @Test
    void publishFailureDoesNotCreateFakeAppliedState() {
        ControllerNode node = ControllerNode.builder()
                .id(5L)
                .controllerKey("ctrl_kitchen")
                .name("Kitchen")
                .propertyId(4L)
                .configurationVersion(8L)
                .status(ControllerStatus.ACTIVE)
                .build();

        when(controllerNodeRepository.findByStatus(ControllerStatus.ACTIVE))
                .thenReturn(List.of(node));
        when(controllableDeviceRepository.findByControllerNodeId(5L))
                .thenReturn(List.of());
        when(mqttService.publishRetainedMessage(anyString(), anyString())).thenReturn(false);

        ControllerConfigService service = new ControllerConfigService(
                controllerNodeRepository,
                controllableDeviceRepository,
                deviceCapabilityRepository,
                deviceControllerBindingRepository,
                controllerOperationalStateRepository,
                mqttService,
                new ObjectMapper());

        service.republishCurrentConfigurations();

        assertEquals(8L, node.getConfigurationVersion());
        verify(controllerOperationalStateRepository, never()).save(any());
    }
}
