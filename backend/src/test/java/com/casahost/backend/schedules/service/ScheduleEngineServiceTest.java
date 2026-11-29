package com.casahost.backend.schedules.service;

import com.casahost.backend.scenes.dto.SceneExecutionResponse;
import com.casahost.backend.automation.AutomationContext;
import com.casahost.backend.scenes.service.SceneExecutionCompletionService;
import com.casahost.backend.scenes.service.SceneExecutionService;
import com.casahost.backend.schedules.config.ScheduleEngineProperties;
import com.casahost.backend.schedules.entity.Schedule;
import com.casahost.backend.schedules.entity.ScheduleRunStatus;
import com.casahost.backend.schedules.repository.ScheduleRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class ScheduleEngineServiceTest {

    @Mock
    private ScheduleRepository scheduleRepository;
    @Mock
    private ScheduleRunService scheduleRunService;
    @Mock
    private SceneExecutionService sceneExecutionService;
    @Mock
    private SceneExecutionCompletionService completionService;
    @Mock
    private ThreadPoolTaskExecutor scheduleExecutor;

    private ScheduleEngineService engine;
    private ScheduleEngineProperties properties;
    private Instant now;

    @BeforeEach
    void setUp() {
        now = Instant.parse("2026-09-01T10:00:00Z");
        properties = new ScheduleEngineProperties();
        engine = new ScheduleEngineService(scheduleRepository, scheduleRunService,
                sceneExecutionService, completionService,
                Clock.fixed(now, ZoneOffset.UTC), properties, scheduleExecutor);
        when(scheduleRunService.findTriggeredRuns()).thenReturn(List.of());
    }

    @Test
    void dispatchesDueScheduleThroughSceneServiceAndCompletesRun() {
        Schedule schedule = mock(Schedule.class);
        when(schedule.getId()).thenReturn(11L);
        ScheduleRunService.ClaimedRun claim = new ScheduleRunService.ClaimedRun(
                101L, 11L, 7L, 9L, now, "schedule:11:2026-09-01T10:00:00Z");
        ScheduleRunService.RunSnapshot snapshot = new ScheduleRunService.RunSnapshot(
                101L, 11L, 7L, 9L, now, claim.idempotencyKey(), ScheduleRunStatus.CLAIMED,
                null, null, now.plus(properties.getClaimLease()), true, null, now);
        when(scheduleRepository.findDue(now)).thenReturn(List.of(schedule));
        when(scheduleRunService.claimDueOccurrence(11L, now)).thenReturn(claim);
        when(scheduleRunService.loadRun(101L)).thenReturn(snapshot);
        when(sceneExecutionService.execute(eq(9L), eq(7L), eq(claim.idempotencyKey()), any(AutomationContext.class)))
                .thenReturn(SceneExecutionResponse.builder().executionId(201L).status("PENDING").build());
        when(scheduleRunService.linkSceneExecutionAndAdvance(101L, 201L, now)).thenReturn(true);
        when(completionService.awaitTerminalStatus(201L)).thenReturn(java.util.concurrent.CompletableFuture.completedFuture("SUCCESS"));

        engine.dispatchDueSchedules();

        ArgumentCaptor<Runnable> task = ArgumentCaptor.forClass(Runnable.class);
        verify(scheduleExecutor).execute(task.capture());
        task.getValue().run();
        verify(sceneExecutionService).execute(eq(9L), eq(7L), eq(claim.idempotencyKey()), any(AutomationContext.class));
        verify(scheduleRunService).linkSceneExecutionAndAdvance(101L, 201L, now);
        verify(scheduleRunService).completeFromScene(101L, 201L, "SUCCESS", now);
    }

    @Test
    void skipsOccurrenceOutsideMisfireGraceWithoutStartingScene() {
        Instant plannedAt = now.minusSeconds(301);
        Schedule schedule = mock(Schedule.class);
        when(schedule.getId()).thenReturn(11L);
        ScheduleRunService.ClaimedRun claim = new ScheduleRunService.ClaimedRun(
                101L, 11L, 7L, 9L, plannedAt, "schedule:11:2026-09-01T09:54:59Z");
        ScheduleRunService.RunSnapshot snapshot = new ScheduleRunService.RunSnapshot(
                101L, 11L, 7L, 9L, plannedAt, claim.idempotencyKey(), ScheduleRunStatus.CLAIMED,
                null, null, now.plus(properties.getClaimLease()), true, null, plannedAt);
        when(scheduleRepository.findDue(now)).thenReturn(List.of(schedule));
        when(scheduleRunService.claimDueOccurrence(11L, now)).thenReturn(claim);
        when(scheduleRunService.loadRun(101L)).thenReturn(snapshot);

        engine.dispatchDueSchedules();

        ArgumentCaptor<Runnable> task = ArgumentCaptor.forClass(Runnable.class);
        verify(scheduleExecutor).execute(task.capture());
        task.getValue().run();
        verify(scheduleRunService).markSkipped(101L, "MISFIRE_GRACE_EXCEEDED",
                "The scheduled time passed its grace period", true, now);
        verifyNoInteractions(sceneExecutionService);
    }
}
