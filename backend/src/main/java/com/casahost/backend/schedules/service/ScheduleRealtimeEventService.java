package com.casahost.backend.schedules.service;

import com.casahost.backend.execution.service.DeviceSseEmitterService;
import com.casahost.backend.schedules.dto.ScheduleChangedEvent;
import com.casahost.backend.schedules.dto.ScheduleRunChangedEvent;
import com.casahost.backend.schedules.entity.Schedule;
import com.casahost.backend.schedules.entity.ScheduleRun;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.task.TaskExecutor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * Publishes committed schedule state over the existing property-scoped Owner
 * SSE connection. Payloads are snapshotted before commit and fanout is always
 * asynchronous so scheduler transactions never wait on a browser.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class ScheduleRealtimeEventService {

    private final DeviceSseEmitterService deviceSseEmitterService;
    @Qualifier("scheduleRealtimeEventExecutor")
    private final TaskExecutor scheduleRealtimeEventExecutor;

    public void emitScheduleAfterCommit(Schedule schedule) {
        if (schedule == null || schedule.getId() == null || schedule.getProperty() == null) return;
        final ScheduleChangedEvent event;
        try {
            event = ScheduleChangedEvent.builder()
                    .scheduleId(schedule.getId())
                    .propertyId(schedule.getProperty().getId())
                    .name(schedule.getName())
                    .enabled(schedule.isEnabled())
                    .nextRunAt(schedule.getNextRunAt())
                    .lastRunAt(schedule.getLastRunAt())
                    .version(schedule.getVersion())
                    .updatedAt(schedule.getUpdatedAt())
                    .archivedAt(schedule.getDeletedAt())
                    .build();
        } catch (RuntimeException ex) {
            log.warn("Unable to snapshot schedule {} for realtime", schedule.getId(), ex);
            return;
        }
        registerAfterCommit(() -> dispatchSchedule(event), "schedule " + schedule.getId());
    }

    public void emitScheduleRunAfterCommit(ScheduleRun run) {
        if (run == null || run.getId() == null || run.getProperty() == null || run.getSchedule() == null) return;
        final ScheduleRunChangedEvent event;
        try {
            event = ScheduleRunChangedEvent.builder()
                    .scheduleRunId(run.getId())
                    .scheduleId(run.getSchedule().getId())
                    .scheduleName(run.getSchedule().getName())
                    .propertyId(run.getProperty().getId())
                    .propertyName(run.getProperty().getName())
                    .plannedAt(run.getPlannedAt())
                    .claimedAt(run.getClaimedAt())
                    .startedAt(run.getStartedAt())
                    .completedAt(run.getCompletedAt())
                    .status(run.getStatus())
                    .sceneExecutionId(run.getSceneExecution() == null ? null : run.getSceneExecution().getId())
                    .failureCode(run.getFailureCode())
                    .failureMessage(safeFailureMessage(run.getFailureCode(), run.getFailureMessage()))
                    .createdAt(run.getCreatedAt())
                    .updatedAt(run.getUpdatedAt())
                    .build();
        } catch (RuntimeException ex) {
            log.warn("Unable to snapshot schedule run {} for realtime", run.getId(), ex);
            return;
        }
        registerAfterCommit(() -> dispatchRun(event), "schedule run " + run.getId());
    }

    private void registerAfterCommit(Runnable dispatch, String description) {
        try {
            if (TransactionSynchronizationManager.isSynchronizationActive()) {
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override
                    public void afterCommit() {
                        schedule(dispatch, description);
                    }
                });
            } else {
                schedule(dispatch, description);
            }
        } catch (RuntimeException ex) {
            log.warn("Unable to register schedule realtime event for {}", description, ex);
        }
    }

    private void schedule(Runnable dispatch, String description) {
        try {
            scheduleRealtimeEventExecutor.execute(dispatch);
        } catch (RuntimeException ex) {
            log.warn("Schedule realtime event dropped for {}", description, ex);
        }
    }

    private void dispatchSchedule(ScheduleChangedEvent event) {
        try {
            deviceSseEmitterService.emitSceneEvent(event.getPropertyId(), "SCHEDULE_CHANGED", event);
        } catch (RuntimeException ex) {
            log.debug("Schedule realtime fanout failed for {}", event.getScheduleId(), ex);
        }
    }

    private void dispatchRun(ScheduleRunChangedEvent event) {
        try {
            deviceSseEmitterService.emitSceneEvent(event.getPropertyId(), "SCHEDULE_RUN_CHANGED", event);
        } catch (RuntimeException ex) {
            log.debug("Schedule run realtime fanout failed for {}", event.getScheduleRunId(), ex);
        }
    }

    private String safeFailureMessage(String code, String message) {
        if (code == null && message == null) return null;
        if ("MISFIRE_GRACE_EXCEEDED".equals(code)) return "The scheduled time was missed.";
        if ("CONTROLLER_NOT_READY".equals(code)) return "The controller was not ready.";
        if ("SCHEDULE_DISABLED".equals(code) || "SCHEDULE_CHANGED".equals(code)) {
            return "The schedule changed before it could run.";
        }
        if (code != null && code.startsWith("SCENE_EXECUTION")) {
            return "The scheduled scene could not be completed.";
        }
        return "The scheduled action could not be completed.";
    }
}
