package com.casahost.backend.execution.service;

import com.casahost.backend.devices.entity.ControllerNode;
import com.casahost.backend.devices.entity.ControllerNodeType;
import com.casahost.backend.devices.entity.ControllerStatus;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.ControllerNodeRepository;
import com.casahost.backend.devices.repository.DeviceCapabilityRepository;
import com.casahost.backend.devices.service.MqttService;
import com.casahost.backend.execution.entity.ControllerAvailability;
import com.casahost.backend.execution.entity.ControllerOperationalState;
import com.casahost.backend.execution.repository.ControllerOperationalStateRepository;
import com.casahost.backend.execution.repository.DeviceControllerBindingRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ControllerConfigServiceLifecycleTest {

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
    void sameVersionAckRefreshesLockedOnlineLifecycleState() {
        ControllerNode node = node(8L);
        Instant previousSeen = Instant.now().minusSeconds(30);
        ControllerOperationalState state = ControllerOperationalState.builder()
                .controllerNodeId(node.getId())
                .availabilityStatus(ControllerAvailability.ONLINE)
                .appliedConfigurationVersion(8L)
                .lastSeenAt(previousSeen)
                .build();
        when(controllerNodeRepository.findByControllerKey(node.getControllerKey())).thenReturn(Optional.of(node));
        when(controllerOperationalStateRepository.findByControllerNodeIdForUpdate(node.getId()))
                .thenReturn(Optional.of(state));

        service().handleConfigAck(node.getControllerKey(), 8L, "APPLIED", null);

        assertEquals(ControllerAvailability.ONLINE, state.getAvailabilityStatus());
        assertEquals(8L, state.getAppliedConfigurationVersion());
        assertNotNull(state.getLastSeenAt());
        assertTrue(state.getLastSeenAt().isAfter(previousSeen));
        verify(controllerOperationalStateRepository).findByControllerNodeIdForUpdate(node.getId());
        verify(controllerOperationalStateRepository, never()).findByControllerNodeId(node.getId());
        verify(controllerOperationalStateRepository).save(state);
    }

    @Test
    void delayedOlderAckCannotRegressAppliedConfigurationVersion() {
        ControllerNode node = node(9L);
        ControllerOperationalState state = ControllerOperationalState.builder()
                .controllerNodeId(node.getId())
                .availabilityStatus(ControllerAvailability.ONLINE)
                .appliedConfigurationVersion(9L)
                .build();
        when(controllerNodeRepository.findByControllerKey(node.getControllerKey())).thenReturn(Optional.of(node));
        when(controllerOperationalStateRepository.findByControllerNodeIdForUpdate(node.getId()))
                .thenReturn(Optional.of(state));

        service().handleConfigAck(node.getControllerKey(), 8L, "APPLIED", null);

        assertEquals(9L, state.getAppliedConfigurationVersion());
        assertEquals(ControllerAvailability.ONLINE, state.getAvailabilityStatus());
        assertNotNull(state.getLastSeenAt());
        verify(controllerOperationalStateRepository).save(state);
    }

    @Test
    void repeatedSameVersionAcksRemainOnlineWithoutStickyDeduplication() {
        ControllerNode node = node(12L);
        ControllerOperationalState state = ControllerOperationalState.builder()
                .controllerNodeId(node.getId())
                .availabilityStatus(ControllerAvailability.ONLINE)
                .appliedConfigurationVersion(12L)
                .build();
        when(controllerNodeRepository.findByControllerKey(node.getControllerKey())).thenReturn(Optional.of(node));
        when(controllerOperationalStateRepository.findByControllerNodeIdForUpdate(node.getId()))
                .thenReturn(Optional.of(state));

        for (int cycle = 0; cycle < 5; cycle++) {
            service().handleConfigAck(node.getControllerKey(), 12L, "APPLIED", null);
            assertEquals(ControllerAvailability.ONLINE, state.getAvailabilityStatus());
            assertEquals(12L, state.getAppliedConfigurationVersion());
            assertNotNull(state.getLastSeenAt());
        }

        verify(controllerOperationalStateRepository, org.mockito.Mockito.times(5))
                .findByControllerNodeIdForUpdate(node.getId());
    }

    private ControllerNode node(long version) {
        return ControllerNode.builder()
                .id(version)
                .controllerKey("ctrl-lifecycle-" + version)
                .name("Lifecycle controller")
                .controllerType(ControllerNodeType.RASPBERRY_PI)
                .propertyId(1L)
                .status(ControllerStatus.ACTIVE)
                .configurationVersion(version)
                .build();
    }

    private ControllerConfigService service() {
        return new ControllerConfigService(
                controllerNodeRepository,
                controllableDeviceRepository,
                deviceCapabilityRepository,
                deviceControllerBindingRepository,
                controllerOperationalStateRepository,
                mqttService,
                new ObjectMapper());
    }
}
