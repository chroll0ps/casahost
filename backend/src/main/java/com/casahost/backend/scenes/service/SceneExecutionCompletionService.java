package com.casahost.backend.scenes.service;

import com.casahost.backend.scenes.entity.SceneExecution;
import com.casahost.backend.scenes.repository.SceneExecutionRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Process-local bridge for observing terminal SceneExecution transitions.
 * PostgreSQL remains authoritative; the scheduler also reconciles durable
 * TRIGGERED rows after a restart.
 */
@Service
@RequiredArgsConstructor
public class SceneExecutionCompletionService {

    private final SceneExecutionRepository sceneExecutionRepository;
    private final ConcurrentHashMap<Long, CopyOnWriteArrayList<CompletableFuture<String>>> waiters =
            new ConcurrentHashMap<>();

    public CompletionStage<String> awaitTerminalStatus(Long executionId) {
        if (executionId == null) {
            return failedFuture(new IllegalArgumentException("executionId must not be null"));
        }

        SceneExecution initial = sceneExecutionRepository.findById(executionId).orElse(null);
        if (initial == null) {
            return failedFuture(new UnknownSceneExecutionException(executionId));
        }
        if (isTerminal(initial.getStatus())) {
            return CompletableFuture.completedFuture(initial.getStatus());
        }

        CompletableFuture<String> future = new CompletableFuture<>();
        waiters.compute(executionId, (key, current) -> {
            CopyOnWriteArrayList<CompletableFuture<String>> registered =
                    current != null ? current : new CopyOnWriteArrayList<>();
            registered.add(future);
            return registered;
        });

        SceneExecution afterRegistration = sceneExecutionRepository.findById(executionId).orElse(null);
        if (afterRegistration == null) {
            future.completeExceptionally(new UnknownSceneExecutionException(executionId));
        } else if (isTerminal(afterRegistration.getStatus())) {
            completeTerminal(executionId, afterRegistration.getStatus());
        }

        future.whenComplete((ignored, ignoredError) -> removeWaiter(executionId, future));
        return future;
    }

    public void notifyTerminalAfterCommit(Long executionId, String status) {
        if (executionId == null || !isTerminal(status)) {
            return;
        }
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            completeTerminal(executionId, status);
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                completeTerminal(executionId, status);
            }
        });
    }

    public int getActiveWaiterCount() {
        return waiters.values().stream().mapToInt(List::size).sum();
    }

    private void completeTerminal(Long executionId, String status) {
        CopyOnWriteArrayList<CompletableFuture<String>> registered = waiters.remove(executionId);
        if (registered == null) {
            return;
        }
        for (CompletableFuture<String> waiter : registered) {
            waiter.complete(status);
        }
    }

    private void removeWaiter(Long executionId, CompletableFuture<String> future) {
        waiters.computeIfPresent(executionId, (key, registered) -> {
            registered.remove(future);
            return registered.isEmpty() ? null : registered;
        });
    }

    private static boolean isTerminal(String status) {
        return "SUCCESS".equals(status) || "FAILED".equals(status) || "PARTIAL_FAILURE".equals(status);
    }

    private static <T> CompletionStage<T> failedFuture(Throwable error) {
        CompletableFuture<T> future = new CompletableFuture<>();
        future.completeExceptionally(error);
        return future;
    }

    public static final class UnknownSceneExecutionException extends RuntimeException {
        public UnknownSceneExecutionException(Long executionId) {
            super("Unknown scene execution: " + executionId);
        }
    }
}
