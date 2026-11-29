package com.casahost.backend.schedules.service;

import com.casahost.backend.automation.AutomationContext;
import com.casahost.backend.scenes.dto.SceneExecutionResponse;
import com.casahost.backend.scenes.service.SceneExecutionCompletionService;
import com.casahost.backend.scenes.service.SceneExecutionService;
import com.casahost.backend.schedules.config.ScheduleEngineProperties;
import com.casahost.backend.schedules.entity.Schedule;
import com.casahost.backend.schedules.entity.ScheduleRunStatus;
import com.casahost.backend.schedules.repository.ScheduleRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Instant;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The single automatic schedule dispatcher. It only claims due occurrences
 * and delegates the actual work to the existing scene execution pipeline.
 */
@Slf4j
@Service
@ConditionalOnProperty(prefix = "casahost.scheduler", name = "enabled", havingValue = "true", matchIfMissing = true)
public class ScheduleEngineService {

    private final ScheduleRepository scheduleRepository;
    private final ScheduleRunService scheduleRunService;
    private final SceneExecutionService sceneExecutionService;
    private final SceneExecutionCompletionService completionService;
    private final Clock clock;
    private final ScheduleEngineProperties properties;
    private final ThreadPoolTaskExecutor scheduleExecutor;

    /** Prevents duplicate in-process completion observers after a scan. */
    private final ConcurrentHashMap<Long, Boolean> observedRuns = new ConcurrentHashMap<>();

    public ScheduleEngineService(ScheduleRepository scheduleRepository,
                                 ScheduleRunService scheduleRunService,
                                 SceneExecutionService sceneExecutionService,
                                 SceneExecutionCompletionService completionService,
                                 @Qualifier("scheduleClock") Clock clock,
                                 ScheduleEngineProperties properties,
                                 @Qualifier("scheduleEngineExecutor") ThreadPoolTaskExecutor scheduleExecutor) {
        this.scheduleRepository = scheduleRepository;
        this.scheduleRunService = scheduleRunService;
        this.sceneExecutionService = sceneExecutionService;
        this.completionService = completionService;
        this.clock = clock;
        this.properties = properties;
        this.scheduleExecutor = scheduleExecutor;
    }

    /**
     * Scans for due schedules. The scan itself never performs physical device
     * work; each claimed occurrence is handed to the bounded worker pool.
     */
    @Scheduled(fixedDelayString = "${casahost.scheduler.scan-interval-ms:10000}",
            initialDelayString = "${casahost.scheduler.initial-delay-ms:1000}")
    public void dispatchDueSchedules() {
        Instant now = clock.instant();
        reconcileTriggeredRuns(now);

        for (Schedule schedule : scheduleRepository.findDue(now)) {
            try {
                ScheduleRunService.ClaimedRun claim = scheduleRunService
                        .claimDueOccurrence(schedule.getId(), now);
                if (claim != null) {
                    submit(claim);
                }
            } catch (DataIntegrityViolationException duplicateClaim) {
                // Another dispatcher won the unique occurrence claim.
                log.debug("Schedule occurrence already claimed scheduleId={}", schedule.getId());
            } catch (RuntimeException failure) {
                log.warn("Schedule claim failed scheduleId={} errorType={}", schedule.getId(),
                        failure.getClass().getSimpleName());
            }
        }
    }

    private void submit(ScheduleRunService.ClaimedRun claim) {
        try {
            scheduleExecutor.execute(() -> processClaimedRun(claim.runId()));
        } catch (RuntimeException rejected) {
            log.warn("Schedule worker rejected runId={} errorType={}", claim.runId(),
                    rejected.getClass().getSimpleName());
            scheduleRunService.markFailed(claim.runId(), "SCHEDULE_EXECUTOR_REJECTED",
                    "The schedule worker queue is full", true, clock.instant());
        }
    }

    private void processClaimedRun(Long runId) {
        boolean linked = false;
        try {
            ScheduleRunService.RunSnapshot run = scheduleRunService.loadRun(runId);
            if (run == null || isTerminal(run)) {
                return;
            }

            Instant now = clock.instant();
            if (!run.scheduleEnabled() || run.scheduleDeletedAt() != null) {
                scheduleRunService.markSkipped(runId, "SCHEDULE_DISABLED",
                        "The schedule is no longer active", false, now);
                return;
            }
            if (!Objects.equals(run.scheduleNextRunAt(), run.plannedAt())) {
                scheduleRunService.markSkipped(runId, "SCHEDULE_CHANGED",
                        "The schedule occurrence changed before dispatch", false, now);
                return;
            }
            if (now.isAfter(run.plannedAt().plus(properties.getMisfireGrace()))) {
                scheduleRunService.markSkipped(runId, "MISFIRE_GRACE_EXCEEDED",
                        "The scheduled time passed its grace period", true, now);
                return;
            }
            if (now.isBefore(run.plannedAt())) {
                return;
            }

            // The scene service performs the authoritative actor, property,
            // scene, capability, and device preflight checks.
            SceneExecutionResponse response = sceneExecutionService.execute(
                    run.actorId(), run.sceneId(), run.idempotencyKey(),
                    AutomationContext.scheduleRoot(run.runId()));
            if (response == null || response.getExecutionId() == null) {
                scheduleRunService.markFailed(runId, "SCENE_EXECUTION_CREATE_FAILED",
                        "The scene could not be started", true, clock.instant());
                return;
            }

            linked = scheduleRunService.linkSceneExecutionAndAdvance(
                    runId, response.getExecutionId(), clock.instant());
            if (linked) {
                observeCompletion(runId, response.getExecutionId());
            }
        } catch (RuntimeException failure) {
            if (!linked) {
                log.warn("Scheduled scene dispatch failed runId={} errorType={}", runId,
                        failure.getClass().getSimpleName());
                scheduleRunService.markFailed(runId, "SCHEDULE_DISPATCH_FAILED",
                        safeMessage(failure), true, clock.instant());
            } else {
                // The durable link exists; completion reconciliation will
                // finish the run without creating a second execution.
                log.warn("Scheduled scene observation setup failed runId={} errorType={}", runId,
                        failure.getClass().getSimpleName());
            }
        }
    }

    private void observeCompletion(Long runId, Long sceneExecutionId) {
        if (observedRuns.putIfAbsent(runId, Boolean.TRUE) != null) {
            return;
        }
        completionService.awaitTerminalStatus(sceneExecutionId).whenComplete((status, failure) -> {
            observedRuns.remove(runId);
            try {
                if (failure != null) {
                    scheduleRunService.markFailed(runId, "SCENE_COMPLETION_OBSERVATION_FAILED",
                            safeMessage(failure), false, clock.instant());
                } else {
                    scheduleRunService.completeFromScene(runId, sceneExecutionId, status, clock.instant());
                }
            } catch (RuntimeException callbackFailure) {
                log.warn("Scheduled scene completion update failed runId={} errorType={}", runId,
                        callbackFailure.getClass().getSimpleName());
            }
        });
    }

    private void reconcileTriggeredRuns(Instant now) {
        for (ScheduleRunService.RunSnapshot run : scheduleRunService.findTriggeredRuns()) {
            try {
                if (isTerminal(run)) {
                    continue;
                }
                if (run.sceneExecutionId() == null) {
                    scheduleRunService.markFailed(run.runId(), "SCENE_EXECUTION_MISSING",
                            "The scheduled scene execution link is missing", false, now);
                } else if (isSceneTerminal(run.sceneExecutionStatus())) {
                    scheduleRunService.completeFromScene(run.runId(), run.sceneExecutionId(),
                            run.sceneExecutionStatus(), now);
                } else {
                    observeCompletion(run.runId(), run.sceneExecutionId());
                }
            } catch (RuntimeException failure) {
                log.warn("Scheduled run reconciliation failed runId={} errorType={}", run.runId(),
                        failure.getClass().getSimpleName());
            }
        }
    }

    private static boolean isTerminal(ScheduleRunService.RunSnapshot run) {
        return run.status() == ScheduleRunStatus.SUCCESS
                || run.status() == ScheduleRunStatus.FAILED
                || run.status() == ScheduleRunStatus.SKIPPED;
    }

    private static boolean isSceneTerminal(String status) {
        return "SUCCESS".equals(status) || "FAILED".equals(status) || "PARTIAL_FAILURE".equals(status);
    }

    private static String safeMessage(Throwable failure) {
        String message = failure.getMessage();
        if (message == null || message.isBlank()) {
            return failure.getClass().getSimpleName();
        }
        return message.length() <= 500 ? message : message.substring(0, 500);
    }
}
