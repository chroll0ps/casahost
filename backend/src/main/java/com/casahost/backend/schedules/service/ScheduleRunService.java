package com.casahost.backend.schedules.service;

import com.casahost.backend.scenes.entity.SceneExecution;
import com.casahost.backend.ml.data.DataEnvironment;
import com.casahost.backend.ml.data.DataEnvironmentProvider;
import com.casahost.backend.scenes.repository.SceneExecutionRepository;
import com.casahost.backend.schedules.config.ScheduleEngineProperties;
import com.casahost.backend.schedules.entity.Schedule;
import com.casahost.backend.schedules.entity.ScheduleRun;
import com.casahost.backend.schedules.entity.ScheduleRunStatus;
import com.casahost.backend.schedules.repository.ScheduleRepository;
import com.casahost.backend.schedules.repository.ScheduleRunRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.DateTimeException;
import java.time.Instant;
import java.time.ZoneId;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/** Durable state transitions for scheduler claims and runs. */
@Slf4j
@Service
public class ScheduleRunService {

    private final ScheduleRepository scheduleRepository;
    private final ScheduleRunRepository scheduleRunRepository;
    private final SceneExecutionRepository sceneExecutionRepository;
    private final ScheduleRecurrenceCalculator recurrenceCalculator;
    private final ScheduleEngineProperties properties;
    private final ScheduleRealtimeEventService scheduleRealtimeEventService;
    private DataEnvironmentProvider dataEnvironmentProvider;

    @Autowired
    public ScheduleRunService(ScheduleRepository scheduleRepository,
                              ScheduleRunRepository scheduleRunRepository,
                              SceneExecutionRepository sceneExecutionRepository,
                              ScheduleRecurrenceCalculator recurrenceCalculator,
                              ScheduleEngineProperties properties,
                              ScheduleRealtimeEventService scheduleRealtimeEventService) {
        this.scheduleRepository = scheduleRepository;
        this.scheduleRunRepository = scheduleRunRepository;
        this.sceneExecutionRepository = sceneExecutionRepository;
        this.recurrenceCalculator = recurrenceCalculator;
        this.properties = properties;
        this.scheduleRealtimeEventService = scheduleRealtimeEventService;
    }

    /** Compatibility constructor retained for focused scheduler unit tests. */
    public ScheduleRunService(ScheduleRepository scheduleRepository,
                              ScheduleRunRepository scheduleRunRepository,
                              SceneExecutionRepository sceneExecutionRepository,
                              ScheduleRecurrenceCalculator recurrenceCalculator,
                              ScheduleEngineProperties properties) {
        this(scheduleRepository, scheduleRunRepository, sceneExecutionRepository, recurrenceCalculator, properties, null);
    }

    @Autowired(required = false)
    void setDataEnvironmentProvider(DataEnvironmentProvider provider) {
        this.dataEnvironmentProvider = provider;
    }

    /**
     * Claims the current nextRunAt occurrence.  The unique database constraint
     * is deliberately allowed to reject a concurrent insert; the dispatcher
     * treats that rejection as a losing claim.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public ClaimedRun claimDueOccurrence(Long scheduleId, Instant now) {
        Schedule schedule = scheduleRepository.findById(scheduleId).orElse(null);
        if (schedule == null || !isDue(schedule, now)) {
            return null;
        }

        Instant plannedAt = schedule.getNextRunAt();
        ScheduleRun run = scheduleRunRepository.findByScheduleIdAndPlannedAt(scheduleId, plannedAt).orElse(null);
        if (run == null) {
            run = ScheduleRun.builder()
                    .schedule(schedule)
                    .property(schedule.getProperty())
                    .plannedAt(plannedAt)
                    .claimedAt(now)
                    .claimOwner(properties.getClaimOwner())
                    .claimExpiresAt(now.plus(properties.getClaimLease()))
                    .status(ScheduleRunStatus.CLAIMED)
                    .idempotencyKey(idempotencyKey(scheduleId, plannedAt))
                    .dataEnvironment(dataEnvironment())
                    .build();
            run = scheduleRunRepository.saveAndFlush(run);
        } else if (isTerminal(run.getStatus())) {
            return null;
        } else if (hasActiveClaim(run, now)) {
            return null;
        } else {
            run.setClaimedAt(now);
            run.setClaimOwner(properties.getClaimOwner());
            run.setClaimExpiresAt(now.plus(properties.getClaimLease()));
            run.setStatus(ScheduleRunStatus.CLAIMED);
            if (run.getIdempotencyKey() == null || run.getIdempotencyKey().isBlank()) {
                run.setIdempotencyKey(idempotencyKey(scheduleId, plannedAt));
            }
            run = scheduleRunRepository.saveAndFlush(run);
        }

        emitScheduleRun(run);
        return toClaimedRun(run);
    }

    @Transactional(readOnly = true, propagation = Propagation.REQUIRES_NEW)
    public RunSnapshot loadRun(Long runId) {
        return scheduleRunRepository.findForExecution(runId).map(this::toSnapshot).orElse(null);
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void markSkipped(Long runId, String failureCode, String failureMessage, boolean advanceSchedule, Instant now) {
        ScheduleRun run = scheduleRunRepository.findForExecution(runId).orElse(null);
        if (run == null || isTerminal(run.getStatus())) {
            return;
        }
        run.setStatus(ScheduleRunStatus.SKIPPED);
        run.setFailureCode(truncate(failureCode, 50));
        run.setFailureMessage(truncate(failureMessage, 500));
        run.setCompletedAt(now);
        Instant previousLastRunAt = run.getSchedule().getLastRunAt();
        run.getSchedule().setLastRunAt(run.getPlannedAt());
        boolean scheduleChanged = !Objects.equals(previousLastRunAt, run.getSchedule().getLastRunAt());
        if (advanceSchedule) {
            scheduleChanged |= advanceScheduleIfCurrent(run.getSchedule(), run.getPlannedAt());
        }
        scheduleRunRepository.save(run);
        if (scheduleChanged) emitSchedule(run.getSchedule());
        emitScheduleRun(run);
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void markFailed(Long runId, String failureCode, String failureMessage, boolean advanceSchedule, Instant now) {
        ScheduleRun run = scheduleRunRepository.findForExecution(runId).orElse(null);
        if (run == null || isTerminal(run.getStatus())) {
            return;
        }
        run.setStatus(ScheduleRunStatus.FAILED);
        run.setFailureCode(truncate(failureCode, 50));
        run.setFailureMessage(truncate(failureMessage, 500));
        run.setCompletedAt(now);
        Instant previousLastRunAt = run.getSchedule().getLastRunAt();
        run.getSchedule().setLastRunAt(run.getPlannedAt());
        boolean scheduleChanged = !Objects.equals(previousLastRunAt, run.getSchedule().getLastRunAt());
        if (advanceSchedule) {
            scheduleChanged |= advanceScheduleIfCurrent(run.getSchedule(), run.getPlannedAt());
        }
        scheduleRunRepository.save(run);
        if (scheduleChanged) emitSchedule(run.getSchedule());
        emitScheduleRun(run);
    }

    /** Links the real SceneExecution and consumes the schedule occurrence. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public boolean linkSceneExecutionAndAdvance(Long runId, Long sceneExecutionId, Instant now) {
        ScheduleRun run = scheduleRunRepository.findForExecution(runId).orElse(null);
        SceneExecution execution = sceneExecutionId == null
                ? null : sceneExecutionRepository.findById(sceneExecutionId).orElse(null);
        if (run == null || execution == null || isTerminal(run.getStatus())) {
            return false;
        }

        run.setSceneExecution(execution);
        run.setStatus(ScheduleRunStatus.TRIGGERED);
        if (run.getStartedAt() == null) {
            run.setStartedAt(now);
        }
        // Keep the claim lease as durable crash-recovery metadata.  The
        // completion observer and the dispatcher recovery scan both use it.
        run.setClaimExpiresAt(now.plus(properties.getClaimLease()));
        boolean scheduleChanged = advanceScheduleIfCurrent(run.getSchedule(), run.getPlannedAt());
        scheduleRunRepository.save(run);
        if (scheduleChanged) emitSchedule(run.getSchedule());
        emitScheduleRun(run);
        return true;
    }

    /** Maps the terminal SceneExecution result to the orchestration run. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void completeFromScene(Long runId, Long sceneExecutionId, String sceneStatus, Instant now) {
        ScheduleRun run = scheduleRunRepository.findForExecution(runId).orElse(null);
        if (run == null || isTerminal(run.getStatus())) {
            return;
        }
        if (run.getSceneExecution() == null
                || !Objects.equals(run.getSceneExecution().getId(), sceneExecutionId)) {
            return;
        }

        SceneExecution execution = sceneExecutionRepository.findById(sceneExecutionId).orElse(null);
        if (execution == null) {
            run.setStatus(ScheduleRunStatus.FAILED);
            run.setFailureCode("SCENE_EXECUTION_NOT_FOUND");
            run.setFailureMessage("The linked scene execution could not be loaded");
        } else if ("SUCCESS".equals(execution.getStatus())) {
            run.setStatus(ScheduleRunStatus.SUCCESS);
            run.setFailureCode(null);
            run.setFailureMessage(null);
        } else if ("FAILED".equals(execution.getStatus()) || "PARTIAL_FAILURE".equals(execution.getStatus())) {
            run.setStatus(ScheduleRunStatus.FAILED);
            run.setFailureCode(truncate(
                    execution.getFailureCode() == null ? "SCENE_EXECUTION_FAILED" : execution.getFailureCode(), 50));
            run.setFailureMessage(truncate(execution.getFailureMessage(), 500));
        } else if (sceneStatus != null && !sceneStatus.isBlank()) {
            // A completion notification can race with a fresh database read;
            // only terminal values are accepted as durable final state.
            return;
        } else {
            return;
        }
        run.setCompletedAt(now);
        Instant previousLastRunAt = run.getSchedule().getLastRunAt();
        run.getSchedule().setLastRunAt(run.getPlannedAt());
        boolean scheduleChanged = !Objects.equals(previousLastRunAt, run.getSchedule().getLastRunAt());
        scheduleRunRepository.save(run);
        if (scheduleChanged) emitSchedule(run.getSchedule());
        emitScheduleRun(run);
    }

    @Transactional(readOnly = true, propagation = Propagation.REQUIRES_NEW)
    public java.util.List<RunSnapshot> findTriggeredRuns() {
        return scheduleRunRepository.findWithExecutionByStatus(ScheduleRunStatus.TRIGGERED).stream()
                .map(this::toSnapshot)
                .toList();
    }

    public static String idempotencyKey(Long scheduleId, Instant plannedAt) {
        return "schedule:" + scheduleId + ":" + plannedAt;
    }

    private boolean isDue(Schedule schedule, Instant now) {
        if (!schedule.isEnabled() || schedule.getDeletedAt() != null || schedule.getNextRunAt() == null
                || now == null || schedule.getNextRunAt().isAfter(now)) {
            return false;
        }
        if (schedule.getEndDate() == null) {
            return true;
        }
        try {
            return !schedule.getNextRunAt().atZone(ZoneId.of(schedule.getTimezone())).toLocalDate()
                    .isAfter(schedule.getEndDate());
        } catch (DateTimeException ex) {
            log.warn("Skipping schedule {} with invalid timezone", schedule.getId());
            return false;
        }
    }

    private boolean hasActiveClaim(ScheduleRun run, Instant now) {
        return (run.getStatus() == ScheduleRunStatus.CLAIMED || run.getStatus() == ScheduleRunStatus.TRIGGERED)
                && run.getClaimExpiresAt() != null
                && run.getClaimExpiresAt().isAfter(now);
    }

    private boolean advanceScheduleIfCurrent(Schedule schedule, Instant plannedAt) {
        if (schedule == null || !Objects.equals(schedule.getNextRunAt(), plannedAt)) {
            return false;
        }
        if (schedule.getRecurrenceType() == com.casahost.backend.schedules.entity.ScheduleRecurrenceType.ONCE) {
            schedule.setNextRunAt(null);
            schedule.setEnabled(false);
            scheduleRepository.save(schedule);
            return true;
        }

        Set<java.time.DayOfWeek> days = schedule.getDays().stream()
                .map(day -> day.getDayOfWeek())
                .collect(Collectors.toSet());
        Instant next = recurrenceCalculator.nextOccurrence(
                schedule.getRecurrenceType(), schedule.getLocalTime(), schedule.getStartDate(), schedule.getEndDate(),
                days, ZoneId.of(schedule.getTimezone()), plannedAt);
        boolean changed = !Objects.equals(schedule.getNextRunAt(), next);
        schedule.setNextRunAt(next);
        scheduleRepository.save(schedule);
        return changed;
    }

    private ClaimedRun toClaimedRun(ScheduleRun run) {
        return new ClaimedRun(run.getId(), run.getSchedule().getId(), run.getSchedule().getScene().getId(),
                run.getSchedule().getCreatedByUser().getId(), run.getPlannedAt(), run.getIdempotencyKey());
    }

    private RunSnapshot toSnapshot(ScheduleRun run) {
        return new RunSnapshot(run.getId(), run.getSchedule().getId(), run.getSchedule().getScene().getId(),
                run.getSchedule().getCreatedByUser().getId(), run.getPlannedAt(), run.getIdempotencyKey(),
                run.getStatus(), run.getSceneExecution() == null ? null : run.getSceneExecution().getId(),
                run.getSceneExecution() == null ? null : run.getSceneExecution().getStatus(),
                run.getClaimExpiresAt(), run.getSchedule().isEnabled(), run.getSchedule().getDeletedAt(),
                run.getSchedule().getNextRunAt());
    }

    private static boolean isTerminal(ScheduleRunStatus status) {
        return status == ScheduleRunStatus.SUCCESS || status == ScheduleRunStatus.FAILED
                || status == ScheduleRunStatus.SKIPPED;
    }

    private static String truncate(String value, int max) {
        if (value == null) return null;
        return value.length() <= max ? value : value.substring(0, max);
    }

    private void emitSchedule(Schedule schedule) {
        if (scheduleRealtimeEventService != null) scheduleRealtimeEventService.emitScheduleAfterCommit(schedule);
    }

    private void emitScheduleRun(ScheduleRun run) {
        if (scheduleRealtimeEventService != null) scheduleRealtimeEventService.emitScheduleRunAfterCommit(run);
    }

    private DataEnvironment dataEnvironment() {
        return dataEnvironmentProvider == null ? DataEnvironment.UNKNOWN : dataEnvironmentProvider.current();
    }

    public record ClaimedRun(Long runId, Long scheduleId, Long sceneId, Long actorId,
                             Instant plannedAt, String idempotencyKey) {
    }

    public record RunSnapshot(Long runId, Long scheduleId, Long sceneId, Long actorId,
                              Instant plannedAt, String idempotencyKey, ScheduleRunStatus status,
                              Long sceneExecutionId, String sceneExecutionStatus, Instant claimExpiresAt,
                              boolean scheduleEnabled, Instant scheduleDeletedAt, Instant scheduleNextRunAt) {
    }
}
