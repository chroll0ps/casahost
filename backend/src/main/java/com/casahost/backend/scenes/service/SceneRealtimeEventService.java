package com.casahost.backend.scenes.service;

import com.casahost.backend.execution.service.DeviceSseEmitterService;
import com.casahost.backend.scenes.dto.SceneExecutionChangedEvent;
import com.casahost.backend.scenes.entity.SceneExecution;
import com.casahost.backend.scenes.entity.SceneExecutionAction;
import com.casahost.backend.scenes.repository.SceneExecutionActionRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.task.TaskExecutor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.Comparator;
import java.util.List;

/**
 * Captures scene state inside the transaction and fans it out only after the
 * transaction commits.  Fanout is dispatched to a separate executor so a
 * slow/dead browser cannot hold up the scene worker.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class SceneRealtimeEventService {

    private static final String ACTION_PENDING = "PENDING";
    private static final String ACTION_SKIPPED = "SKIPPED";
    private static final String ACTION_SUCCESS = "SUCCESS";
    private static final String ACTION_FAILED = "FAILED";
    private static final String ACTION_REJECTED = "REJECTED";
    private static final String ACTION_TIMEOUT = "TIMEOUT";

    private final SceneExecutionActionRepository sceneExecutionActionRepository;
    private final DeviceSseEmitterService deviceSseEmitterService;
    @Qualifier("sceneRealtimeEventExecutor")
    private final TaskExecutor sceneRealtimeEventExecutor;

    /**
     * Builds an immutable event while the caller's transaction is active.
     * Registration is after-commit, so rollback cannot leak this state.
     */
    public void emitAfterCommit(SceneExecution execution) {
        final SceneExecutionChangedEvent event;
        try {
            event = snapshot(execution);
        } catch (RuntimeException ex) {
            // Realtime preparation is deliberately best-effort. A malformed
            // subscriber payload must never roll back the durable transition.
            log.warn("Unable to snapshot scene execution {} for realtime", execution.getId(), ex);
            return;
        }
        Runnable dispatch = () -> dispatch(event);
        try {
            if (TransactionSynchronizationManager.isSynchronizationActive()) {
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override
                    public void afterCommit() {
                        schedule(dispatch, event.getExecutionId());
                    }
                });
            } else {
                // The caller is already outside a transaction; the state is
                // durable and can be dispatched asynchronously immediately.
                schedule(dispatch, event.getExecutionId());
            }
        } catch (RuntimeException ex) {
            log.warn("Unable to register scene realtime event for execution {}", execution.getId(), ex);
        }
    }

    private void schedule(Runnable dispatch, Long executionId) {
        try {
            sceneRealtimeEventExecutor.execute(dispatch);
        } catch (RuntimeException ex) {
            // A saturated realtime queue must not fail or roll back the
            // already-committed scene execution.
            log.warn("Scene realtime event dropped for execution {}", executionId, ex);
        }
    }

    private void dispatch(SceneExecutionChangedEvent event) {
        try {
            deviceSseEmitterService.emitSceneEvent(event.getPropertyId(),
                    "SCENE_EXECUTION_CHANGED", event);
        } catch (RuntimeException ex) {
            // Realtime delivery is best-effort and must never fail execution.
            log.debug("Scene realtime fanout failed for execution {}", event.getExecutionId(), ex);
        }
    }

    private SceneExecutionChangedEvent snapshot(SceneExecution execution) {
        List<SceneExecutionAction> actions = sceneExecutionActionRepository
                .findBySceneExecutionIdOrderByExecutionOrderAsc(execution.getId()).stream()
                .sorted(Comparator.comparing(SceneExecutionAction::getExecutionOrder))
                .toList();

        int completed = (int) actions.stream().filter(action -> isTerminalAction(action.getStatus())).count();
        int failed = (int) actions.stream().filter(action -> isFailedAction(action.getStatus())).count();
        SceneExecutionAction current = chooseCurrentAction(actions);

        return SceneExecutionChangedEvent.builder()
                .sceneId(execution.getScene().getId())
                .sceneName(execution.getScene().getName())
                .executionId(execution.getId())
                .propertyId(execution.getProperty().getId())
                .status(execution.getStatus())
                .totalActions(actions.size())
                .completedActions(completed)
                .failedActions(failed)
                .currentAction(current == null ? null : currentAction(current))
                .failureCode(execution.getFailureCode())
                .startedAt(execution.getStartedAt())
                .completedAt(execution.getCompletedAt())
                .build();
    }

    private SceneExecutionAction chooseCurrentAction(List<SceneExecutionAction> actions) {
        return actions.stream()
                .filter(action -> "RUNNING".equals(action.getStatus()))
                .findFirst()
                .orElseGet(() -> actions.stream()
                        .filter(action -> !ACTION_PENDING.equals(action.getStatus())
                                && !ACTION_SKIPPED.equals(action.getStatus()))
                        .reduce((first, second) -> second)
                        .orElse(actions.isEmpty() ? null : actions.get(0)));
    }

    private SceneExecutionChangedEvent.CurrentAction currentAction(SceneExecutionAction action) {
        String requestId = action.getDeviceCommand() == null ? null : action.getDeviceCommand().getRequestId();
        return SceneExecutionChangedEvent.CurrentAction.builder()
                .executionActionId(action.getId())
                .deviceId(action.getControllableDevice().getId())
                .deviceName(action.getDeviceDisplayName())
                .capabilityCode(action.getCapabilityCode())
                .executionOrder(action.getExecutionOrder())
                .status(action.getStatus())
                .requestId(requestId)
                .build();
    }

    private static boolean isTerminalAction(String status) {
        return ACTION_SUCCESS.equals(status) || ACTION_FAILED.equals(status)
                || ACTION_REJECTED.equals(status) || ACTION_TIMEOUT.equals(status);
    }

    private static boolean isFailedAction(String status) {
        return ACTION_FAILED.equals(status) || ACTION_REJECTED.equals(status) || ACTION_TIMEOUT.equals(status);
    }
}
