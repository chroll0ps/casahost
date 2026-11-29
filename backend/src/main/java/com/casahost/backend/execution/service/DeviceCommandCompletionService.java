package com.casahost.backend.execution.service;

import com.casahost.backend.execution.entity.CommandStatus;
import com.casahost.backend.execution.entity.DeviceCommand;
import com.casahost.backend.execution.repository.DeviceCommandRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Duration;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;

/**
 * Process-local notification bridge for terminal device-command status.
 *
 * <p>The database remains the source of truth.  Waiters always perform a
 * database read before registration and once again after registration; this
 * bridge only makes an already-committed transition observable without
 * polling.  Terminal notifications are registered with the current
 * transaction and delivered only from {@code afterCommit}.</p>
 */
@Service
@RequiredArgsConstructor
public class DeviceCommandCompletionService {

    private final DeviceCommandRepository deviceCommandRepository;

    private final ConcurrentHashMap<String, CopyOnWriteArrayList<CompletableFuture<CommandStatus>>> waiters =
            new ConcurrentHashMap<>();

    /**
     * Awaits a terminal status for a committed command.
     *
     * <p>An observation timeout only completes this stage exceptionally; it
     * never changes the command row.  The existing command timeout sweeper
     * remains the sole authority for the TIMEOUT status.</p>
     */
    public CompletionStage<CommandStatus> awaitTerminalStatus(String requestId, Duration timeout) {
        if (requestId == null || requestId.isBlank()) {
            return failedFuture(new IllegalArgumentException("requestId must not be blank"));
        }
        if (timeout == null || timeout.isZero() || timeout.isNegative()) {
            return failedFuture(new IllegalArgumentException("timeout must be positive"));
        }

        final long timeoutMillis;
        try {
            timeoutMillis = timeout.toMillis();
        } catch (ArithmeticException ex) {
            return failedFuture(new IllegalArgumentException("timeout is too large", ex));
        }
        if (timeoutMillis <= 0) {
            return failedFuture(new IllegalArgumentException("timeout must be at least one millisecond"));
        }

        DeviceCommand initial = deviceCommandRepository.findByRequestId(requestId).orElse(null);
        if (initial == null) {
            return failedFuture(new UnknownDeviceCommandException(requestId));
        }
        if (isTerminal(initial.getStatus())) {
            return CompletableFuture.completedFuture(initial.getStatus());
        }

        CompletableFuture<CommandStatus> future = new CompletableFuture<>();
        waiters.compute(requestId, (key, current) -> {
            CopyOnWriteArrayList<CompletableFuture<CommandStatus>> registered =
                    current != null ? current : new CopyOnWriteArrayList<>();
            registered.add(future);
            return registered;
        });

        // Close the read/register race: a terminal transition may have
        // committed between the first read and waiter registration.
        DeviceCommand afterRegistration = deviceCommandRepository.findByRequestId(requestId).orElse(null);
        if (afterRegistration == null) {
            future.completeExceptionally(new UnknownDeviceCommandException(requestId));
        } else if (isTerminal(afterRegistration.getStatus())) {
            notifyTerminalAfterCommit(requestId, afterRegistration.getStatus());
        }

        future.whenComplete((ignoredStatus, ignoredError) -> removeWaiter(requestId, future));
        future.orTimeout(timeoutMillis, TimeUnit.MILLISECONDS);
        return future;
    }

    /**
     * Publishes a terminal transition to registered waiters after the current
     * transaction commits.  If there is no active transaction, the caller is
     * already outside a transactional boundary and notification is immediate.
     */
    public void notifyTerminalAfterCommit(String requestId, CommandStatus status) {
        if (requestId == null || !isTerminal(status)) {
            return;
        }

        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            completeTerminal(requestId, status);
            return;
        }

        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                completeTerminal(requestId, status);
            }
        });
    }

    /** Returns the number of currently registered, non-terminal waiters. */
    public int getActiveWaiterCount() {
        return waiters.values().stream().mapToInt(List::size).sum();
    }

    private void completeTerminal(String requestId, CommandStatus status) {
        CopyOnWriteArrayList<CompletableFuture<CommandStatus>> registered = waiters.remove(requestId);
        if (registered == null) {
            return;
        }

        // Keep this callback deliberately tiny.  Consumers that need heavier
        // work must use an async continuation on their managed executor so a
        // Paho MQTT callback is never used as an orchestration thread.
        for (CompletableFuture<CommandStatus> waiter : registered) {
            waiter.complete(status);
        }
    }

    private void removeWaiter(String requestId, CompletableFuture<CommandStatus> future) {
        waiters.computeIfPresent(requestId, (key, registered) -> {
            registered.remove(future);
            return registered.isEmpty() ? null : registered;
        });
    }

    private static boolean isTerminal(CommandStatus status) {
        return status == CommandStatus.SUCCESS
                || status == CommandStatus.FAILED
                || status == CommandStatus.REJECTED
                || status == CommandStatus.TIMEOUT;
    }

    private static <T> CompletionStage<T> failedFuture(Throwable error) {
        CompletableFuture<T> future = new CompletableFuture<>();
        future.completeExceptionally(error);
        return future;
    }

    public static final class UnknownDeviceCommandException extends RuntimeException {
        public UnknownDeviceCommandException(String requestId) {
            super("Unknown device command: " + requestId);
        }
    }
}
