package com.casahost.backend.execution.service;

import com.casahost.backend.execution.entity.CommandStatus;
import com.casahost.backend.execution.entity.DeviceCommand;
import com.casahost.backend.execution.repository.DeviceCommandRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Duration;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class DeviceCommandCompletionServiceTest {

    private static final Duration OBSERVATION_TIMEOUT = Duration.ofSeconds(1);

    @Mock
    private DeviceCommandRepository deviceCommandRepository;

    @InjectMocks
    private DeviceCommandCompletionService completionService;

    @AfterEach
    void clearTransactionSynchronization() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void alreadySuccessfulCommandCompletesImmediatelyWithoutRegisteringAWaiter() throws Exception {
        when(deviceCommandRepository.findByRequestId("cmd_success"))
                .thenReturn(Optional.of(command("cmd_success", CommandStatus.SUCCESS)));

        CompletableFuture<CommandStatus> result = completionService
                .awaitTerminalStatus("cmd_success", OBSERVATION_TIMEOUT)
                .toCompletableFuture();

        assertEquals(CommandStatus.SUCCESS, result.get(100, TimeUnit.MILLISECONDS));
        assertEquals(0, completionService.getActiveWaiterCount());
    }

    @Test
    void alreadyFailedCommandCompletesImmediately() throws Exception {
        when(deviceCommandRepository.findByRequestId("cmd_failed"))
                .thenReturn(Optional.of(command("cmd_failed", CommandStatus.FAILED)));

        assertEquals(CommandStatus.FAILED, completionService
                .awaitTerminalStatus("cmd_failed", OBSERVATION_TIMEOUT)
                .toCompletableFuture()
                .get(100, TimeUnit.MILLISECONDS));
    }

    @Test
    void pendingCommandCompletesAfterCommittedSuccessNotification() throws Exception {
        when(deviceCommandRepository.findByRequestId("cmd_pending_success"))
                .thenReturn(Optional.of(command("cmd_pending_success", CommandStatus.PENDING)));

        CompletableFuture<CommandStatus> result = completionService
                .awaitTerminalStatus("cmd_pending_success", OBSERVATION_TIMEOUT)
                .toCompletableFuture();
        assertFalse(result.isDone());

        beginSynchronization();
        completionService.notifyTerminalAfterCommit("cmd_pending_success", CommandStatus.SUCCESS);
        assertFalse(result.isDone(), "terminal notifications must wait for commit");
        triggerAfterCommit();

        assertEquals(CommandStatus.SUCCESS, result.get(100, TimeUnit.MILLISECONDS));
        assertEquals(0, completionService.getActiveWaiterCount());
    }

    @Test
    void failedRejectedAndTimeoutNotificationsCompleteTheirWaiters() throws Exception {
        for (CommandStatus terminal : new CommandStatus[]{
                CommandStatus.FAILED, CommandStatus.REJECTED, CommandStatus.TIMEOUT}) {
            String requestId = "cmd_" + terminal.name().toLowerCase();
            when(deviceCommandRepository.findByRequestId(requestId))
                    .thenReturn(Optional.of(command(requestId, CommandStatus.SENT)));

            CompletableFuture<CommandStatus> result = completionService
                    .awaitTerminalStatus(requestId, OBSERVATION_TIMEOUT)
                    .toCompletableFuture();
            completionService.notifyTerminalAfterCommit(requestId, terminal);

            assertEquals(terminal, result.get(100, TimeUnit.MILLISECONDS));
        }
        assertEquals(0, completionService.getActiveWaiterCount());
    }

    @Test
    void registrationRecheckClosesTheTerminalTransitionRace() throws Exception {
        DeviceCommand pending = command("cmd_race", CommandStatus.PENDING);
        DeviceCommand success = command("cmd_race", CommandStatus.SUCCESS);
        AtomicInteger reads = new AtomicInteger();
        when(deviceCommandRepository.findByRequestId("cmd_race")).thenAnswer(invocation ->
                Optional.of(reads.incrementAndGet() == 1 ? pending : success));

        CompletableFuture<CommandStatus> result = completionService
                .awaitTerminalStatus("cmd_race", OBSERVATION_TIMEOUT)
                .toCompletableFuture();

        assertEquals(CommandStatus.SUCCESS, result.get(100, TimeUnit.MILLISECONDS));
        assertEquals(0, completionService.getActiveWaiterCount());
    }

    @Test
    void unknownRequestIdCompletesExceptionally() {
        when(deviceCommandRepository.findByRequestId("cmd_unknown")).thenReturn(Optional.empty());

        CompletableFuture<CommandStatus> result = completionService
                .awaitTerminalStatus("cmd_unknown", OBSERVATION_TIMEOUT)
                .toCompletableFuture();

        ExecutionException error = assertThrows(ExecutionException.class,
                () -> result.get(100, TimeUnit.MILLISECONDS));
        assertTrue(error.getCause() instanceof DeviceCommandCompletionService.UnknownDeviceCommandException);
        assertEquals(0, completionService.getActiveWaiterCount());
    }

    @Test
    void observationTimeoutIsExceptionalAndDoesNotMutateTheCommand() throws Exception {
        DeviceCommand pending = command("cmd_observe_timeout", CommandStatus.PENDING);
        when(deviceCommandRepository.findByRequestId("cmd_observe_timeout"))
                .thenReturn(Optional.of(pending));

        CompletableFuture<CommandStatus> result = completionService
                .awaitTerminalStatus("cmd_observe_timeout", Duration.ofMillis(20))
                .toCompletableFuture();

        ExecutionException error = assertThrows(ExecutionException.class,
                () -> result.get(500, TimeUnit.MILLISECONDS));
        assertTrue(error.getCause() instanceof TimeoutException);
        assertEquals(CommandStatus.PENDING, pending.getStatus());
        assertEquals(0, completionService.getActiveWaiterCount());
    }

    @Test
    void rollbackDoesNotCompleteTheWaiter() {
        when(deviceCommandRepository.findByRequestId("cmd_rollback"))
                .thenReturn(Optional.of(command("cmd_rollback", CommandStatus.SENT)));

        CompletableFuture<CommandStatus> result = completionService
                .awaitTerminalStatus("cmd_rollback", OBSERVATION_TIMEOUT)
                .toCompletableFuture();

        beginSynchronization();
        completionService.notifyTerminalAfterCommit("cmd_rollback", CommandStatus.SUCCESS);
        for (TransactionSynchronization synchronization : TransactionSynchronizationManager.getSynchronizations()) {
            synchronization.afterCompletion(TransactionSynchronization.STATUS_ROLLED_BACK);
        }

        assertFalse(result.isDone());
        assertTrue(result.cancel(false));
        assertEquals(0, completionService.getActiveWaiterCount());
    }

    @Test
    void multipleWaitersForOneCommandAllReceiveTheTerminalStatus() throws Exception {
        when(deviceCommandRepository.findByRequestId("cmd_many"))
                .thenReturn(Optional.of(command("cmd_many", CommandStatus.PENDING)));

        CompletableFuture<CommandStatus> first = completionService
                .awaitTerminalStatus("cmd_many", OBSERVATION_TIMEOUT).toCompletableFuture();
        CompletableFuture<CommandStatus> second = completionService
                .awaitTerminalStatus("cmd_many", OBSERVATION_TIMEOUT).toCompletableFuture();
        assertEquals(2, completionService.getActiveWaiterCount());

        completionService.notifyTerminalAfterCommit("cmd_many", CommandStatus.SUCCESS);

        assertEquals(CommandStatus.SUCCESS, first.get(100, TimeUnit.MILLISECONDS));
        assertEquals(CommandStatus.SUCCESS, second.get(100, TimeUnit.MILLISECONDS));
        assertEquals(0, completionService.getActiveWaiterCount());
    }

    @Test
    void cancellationCleansUpTheRegisteredWaiter() {
        when(deviceCommandRepository.findByRequestId("cmd_cancel"))
                .thenReturn(Optional.of(command("cmd_cancel", CommandStatus.PENDING)));

        CompletableFuture<CommandStatus> result = completionService
                .awaitTerminalStatus("cmd_cancel", OBSERVATION_TIMEOUT).toCompletableFuture();
        assertEquals(1, completionService.getActiveWaiterCount());

        assertTrue(result.cancel(false));
        assertEquals(0, completionService.getActiveWaiterCount());
    }

    @Test
    void terminalStatusNotificationIsIgnoredForNonTerminalStatuses() {
        when(deviceCommandRepository.findByRequestId("cmd_non_terminal"))
                .thenReturn(Optional.of(command("cmd_non_terminal", CommandStatus.PENDING)));

        CompletableFuture<CommandStatus> result = completionService
                .awaitTerminalStatus("cmd_non_terminal", OBSERVATION_TIMEOUT).toCompletableFuture();
        completionService.notifyTerminalAfterCommit("cmd_non_terminal", CommandStatus.SENT);

        assertFalse(result.isDone());
        assertEquals(1, completionService.getActiveWaiterCount());
        result.cancel(false);
    }

    private static DeviceCommand command(String requestId, CommandStatus status) {
        return DeviceCommand.builder().requestId(requestId).status(status).build();
    }

    private static void beginSynchronization() {
        TransactionSynchronizationManager.initSynchronization();
    }

    private static void triggerAfterCommit() {
        for (TransactionSynchronization synchronization : TransactionSynchronizationManager.getSynchronizations()) {
            synchronization.afterCommit();
        }
        TransactionSynchronizationManager.clearSynchronization();
    }
}
