package com.casahost.backend.ai;

import com.casahost.backend.devices.dto.OwnerDeviceResponse;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.execution.service.DeviceExecutionService;
import com.casahost.backend.permissions.service.DeviceAuthorizationService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.*;

/** Deterministic safety coverage for proposal-vs-confirmation boundaries. */
@ExtendWith(MockitoExtension.class)
class AssistantDeviceActionSafetyTest {
    @Mock private DeviceAuthorizationService authorization;
    @Mock private DeviceExecutionService execution;
    @Mock private AssistantActionMetrics metrics;
    @Mock private AssistantDeviceActionAuditService audit;
    @Mock private AssistantRuntimeStateService runtime;

    private AssistantDeviceActionService service;
    private AssistantToolContextService.ContextRecord context;

    @BeforeEach
    void setUp() {
        service = new AssistantDeviceActionService(authorization, execution, metrics, audit, runtime);
        context = new AssistantToolContextService.ContextRecord(
                UUID.randomUUID(), 7L, 11L, Instant.now().plusSeconds(60), "tx");
    }

    @Test
    void unsupportedCapabilityIsRejectedBeforeAnyCanonicalMutation() {
        when(authorization.resolveOwnerPropertyDevices(7L, 11L)).thenReturn(List.of(
                OwnerDeviceResponse.builder().id(91L).displayName("Light").roomName("Bedroom")
                        .deviceType(DeviceType.LIGHT).canView(true).canControl(true)
                        .allowedCommands(List.of("TURN_ON", "TURN_OFF"))
                        .technicalCapabilities(List.of("TURN_ON", "TURN_OFF")).build()));
        var input = new AssistantToolDtos.DeviceActionProposalInput(
                UUID.randomUUID(), UUID.randomUUID(), "Bedroom", "light",
                "SET_TEMPERATURE", "SET_TEMPERATURE", 22, Instant.now().plusSeconds(60), "tx");

        var result = service.propose(context, input);

        assertEquals("BLOCKED", result.outcome());
        assertEquals("CAPABILITY_NOT_SUPPORTED", result.message());
        verifyNoInteractions(execution);
        verify(runtime, never()).put(any(), any(), any(), any(), any(), any(), any(), any(), any(), any());
    }

    @Test
    void supportedButDeniedCommandStaysAuthorizationBlocked() {
        when(authorization.resolveOwnerPropertyDevices(7L, 11L)).thenReturn(List.of(
                OwnerDeviceResponse.builder().id(92L).displayName("Light").roomName("Bedroom")
                        .deviceType(DeviceType.LIGHT).canView(true).canControl(true)
                        .allowedCommands(List.of("TURN_OFF"))
                        .technicalCapabilities(List.of("TURN_ON", "TURN_OFF")).build()));
        var input = new AssistantToolDtos.DeviceActionProposalInput(
                UUID.randomUUID(), UUID.randomUUID(), "Bedroom", "Light",
                "TURN_ON", "TURN_ON", null, Instant.now().plusSeconds(60), "tx");

        var result = service.propose(context, input);

        assertEquals("BLOCKED", result.outcome());
        assertEquals("CAPABILITY_NOT_AUTHORIZED", result.message());
        verifyNoInteractions(execution);
        verify(runtime, never()).put(any(), any(), any(), any(), any(), any(), any(), any(), any(), any());
    }

    @Test
    void nonNullPowerActionValueIsRejectedBeforeResolutionOrMutation() {
        for (String action : List.of("TURN_ON", "TURN_OFF")) {
            for (Object value : List.of("ON", "OFF", 50, "23 degrees")) {
                var input = new AssistantToolDtos.DeviceActionProposalInput(
                        UUID.randomUUID(), UUID.randomUUID(), "Bedroom", "Light",
                        action, action, value, Instant.now().plusSeconds(60), "tx");
                CustomException failure = assertThrows(CustomException.class, () -> service.propose(context, input));
                assertEquals("ACTION_PARAMETER_NOT_ALLOWED", failure.getError());
            }
        }
        verifyNoInteractions(authorization, execution, runtime);
    }
}
