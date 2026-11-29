package com.casahost.backend.execution.service;

import com.casahost.backend.execution.entity.CommandStatus;
import com.casahost.backend.execution.entity.DeviceCommand;
import com.casahost.backend.execution.repository.DeviceCommandRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class DeviceCommandTransactionServiceTest {

    @Mock
    private DeviceCommandRepository deviceCommandRepository;

    @Mock
    private DeviceCommandCompletionService deviceCommandCompletionService;

    @InjectMocks
    private DeviceCommandTransactionService transactionService;

    @Test
    void createsPendingCommandInDedicatedTransactionBoundary() {
        DeviceCommand command = DeviceCommand.builder()
                .requestId("cmd_pending")
                .status(CommandStatus.PENDING)
                .build();
        when(deviceCommandRepository.save(command)).thenReturn(command);

        assertSame(command, transactionService.createPending(command));
        verify(deviceCommandRepository).save(command);
    }

    @Test
    void sentTransitionSucceedsOnlyWhenRepositoryCompareAndSetMatchesPending() {
        Instant sentAt = Instant.now();
        when(deviceCommandRepository.markSentIfPending(
                "cmd_fast_ack", CommandStatus.PENDING, CommandStatus.SENT, sentAt))
                .thenReturn(0);

        assertFalse(transactionService.markSentIfPending("cmd_fast_ack", sentAt));
        verify(deviceCommandRepository).markSentIfPending(
                "cmd_fast_ack", CommandStatus.PENDING, CommandStatus.SENT, sentAt);
    }

    @Test
    void publishFailureUsesExistingFailedLifecycleOnlyWhilePending() {
        Instant completedAt = Instant.now();
        when(deviceCommandRepository.markPublishFailedIfPending(
                "cmd_publish_failure",
                CommandStatus.PENDING,
                CommandStatus.FAILED,
                "MQTT_PUBLISH_FAILED",
                completedAt))
                .thenReturn(1);

        assertTrue(transactionService.markPublishFailedIfPending("cmd_publish_failure", completedAt));
        verify(deviceCommandRepository).markPublishFailedIfPending(
                "cmd_publish_failure",
                CommandStatus.PENDING,
                CommandStatus.FAILED,
                "MQTT_PUBLISH_FAILED",
                completedAt);
        verify(deviceCommandCompletionService).notifyTerminalAfterCommit(
                "cmd_publish_failure", CommandStatus.FAILED);
    }
}
