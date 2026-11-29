package com.casahost.backend.execution.controller;

import com.casahost.backend.common.security.AuthenticatedPrincipal;
import com.casahost.backend.execution.entity.CommandStatus;
import com.casahost.backend.execution.entity.DeviceCommand;
import com.casahost.backend.execution.repository.DeviceCommandRepository;
import com.casahost.backend.execution.service.DeviceExecutionService;
import com.casahost.backend.permissions.service.DeviceAuthorizationService;
import com.casahost.backend.users.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.core.Authentication;

import java.time.Instant;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class OwnerDeviceCommandStatusControllerTest {
    @Mock DeviceExecutionService execution;
    @Mock UserRepository users;
    @Mock DeviceCommandRepository commands;
    @Mock DeviceAuthorizationService authorization;
    @Mock Authentication authentication;

    private OwnerDeviceCommandController controller() {
        when(authentication.getName()).thenReturn("owner@example.test");
        when(authentication.getPrincipal()).thenReturn(AuthenticatedPrincipal.builder()
                .userId(7L).email("owner@example.test").build());
        return new OwnerDeviceCommandController(execution, users, commands, authorization);
    }

    @Test
    void acceptedCommandIsNotPresentedAsTerminalSuccess() {
        var controller = controller();
        var command = DeviceCommand.builder().id(8L).requestId("cmd_abc")
                .controllableDeviceId(3L).requestedByUserId(7L).status(CommandStatus.SENT).build();
        when(commands.findByRequestId("cmd_abc")).thenReturn(Optional.of(command));

        var result = controller.commandStatus(authentication, 3L, "cmd_abc");

        assertEquals("SENT", result.getBody().status());
        verify(authorization).resolveOwnerDeviceDetail(7L, 3L);
    }

    @Test
    void terminalAckAndFailureExposePersistedStatusOnly() {
        var controller = controller();
        var command = DeviceCommand.builder().id(8L).requestId("cmd_abc")
                .controllableDeviceId(3L).requestedByUserId(7L).status(CommandStatus.SUCCESS)
                .completedAt(Instant.parse("2026-01-01T00:00:00Z")).build();
        when(commands.findByRequestId("cmd_abc")).thenReturn(Optional.of(command));
        assertEquals("SUCCESS", controller.commandStatus(authentication, 3L, "cmd_abc").getBody().status());
        command.setStatus(CommandStatus.FAILED);
        command.setFailureCode("MQTT_PUBLISH_FAILED");
        assertEquals("MQTT_PUBLISH_FAILED", controller.commandStatus(authentication, 3L, "cmd_abc").getBody().failureCode());
    }

    @Test
    void otherOwnerOrDeviceCannotReadStatus() {
        var controller = controller();
        var command = DeviceCommand.builder().id(8L).requestId("cmd_abc")
                .controllableDeviceId(3L).requestedByUserId(99L).status(CommandStatus.SUCCESS).build();
        when(commands.findByRequestId("cmd_abc")).thenReturn(Optional.of(command));
        assertEquals(404, controller.commandStatus(authentication, 3L, "cmd_abc").getStatusCode().value());
        command.setRequestedByUserId(7L);
        assertEquals(404, controller.commandStatus(authentication, 4L, "cmd_abc").getStatusCode().value());
    }
}
