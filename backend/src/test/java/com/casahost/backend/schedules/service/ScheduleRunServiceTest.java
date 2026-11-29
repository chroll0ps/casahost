package com.casahost.backend.schedules.service;

import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.scenes.entity.Scene;
import com.casahost.backend.scenes.entity.SceneExecution;
import com.casahost.backend.scenes.repository.SceneExecutionRepository;
import com.casahost.backend.schedules.config.ScheduleEngineProperties;
import com.casahost.backend.schedules.entity.Schedule;
import com.casahost.backend.schedules.entity.ScheduleRecurrenceType;
import com.casahost.backend.schedules.entity.ScheduleRun;
import com.casahost.backend.schedules.entity.ScheduleRunStatus;
import com.casahost.backend.schedules.repository.ScheduleRepository;
import com.casahost.backend.schedules.repository.ScheduleRunRepository;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class ScheduleRunServiceTest {

    @Mock
    private ScheduleRepository scheduleRepository;
    @Mock
    private ScheduleRunRepository scheduleRunRepository;
    @Mock
    private SceneExecutionRepository sceneExecutionRepository;
    @Mock
    private ScheduleRecurrenceCalculator recurrenceCalculator;

    private ScheduleEngineProperties properties;
    private ScheduleRunService service;
    private Schedule schedule;
    private Instant now;

    @BeforeEach
    void setUp() {
        properties = new ScheduleEngineProperties();
        properties.setClaimOwner("test-worker");
        properties.setClaimLease(java.time.Duration.ofMinutes(2));
        now = Instant.parse("2026-09-01T10:00:00Z");
        service = new ScheduleRunService(scheduleRepository, scheduleRunRepository,
                sceneExecutionRepository, recurrenceCalculator, properties);

        Property property = Property.builder().id(4L).build();
        Scene scene = Scene.builder().id(7L).property(property).active(true).build();
        User actor = User.builder().id(9L).role(Role.OWNER).build();
        schedule = Schedule.builder()
                .id(11L)
                .property(property)
                .scene(scene)
                .createdByUser(actor)
                .enabled(true)
                .timezone("UTC")
                .recurrenceType(ScheduleRecurrenceType.DAILY)
                .localTime(LocalTime.of(10, 0))
                .startDate(LocalDate.of(2026, 1, 1))
                .nextRunAt(now)
                .build();
    }

    @Test
    void claimsDueOccurrenceWithDeterministicIdempotencyKey() {
        when(scheduleRepository.findById(11L)).thenReturn(Optional.of(schedule));
        when(scheduleRunRepository.findByScheduleIdAndPlannedAt(11L, now)).thenReturn(Optional.empty());
        when(scheduleRunRepository.saveAndFlush(any(ScheduleRun.class))).thenAnswer(invocation -> {
            ScheduleRun run = invocation.getArgument(0);
            run.setId(101L);
            return run;
        });

        ScheduleRunService.ClaimedRun claim = service.claimDueOccurrence(11L, now);

        assertNotNull(claim);
        assertEquals(101L, claim.runId());
        assertEquals("schedule:11:2026-09-01T10:00:00Z", claim.idempotencyKey());
        verify(scheduleRunRepository).saveAndFlush(argThat(run ->
                run.getStatus() == ScheduleRunStatus.CLAIMED
                        && "test-worker".equals(run.getClaimOwner())
                        && now.plusSeconds(120).equals(run.getClaimExpiresAt())));
    }

    @Test
    void doesNotReclaimAnActiveOccurrence() {
        ScheduleRun existing = ScheduleRun.builder()
                .id(101L).schedule(schedule).plannedAt(now)
                .status(ScheduleRunStatus.CLAIMED)
                .claimExpiresAt(now.plusSeconds(30))
                .build();
        when(scheduleRepository.findById(11L)).thenReturn(Optional.of(schedule));
        when(scheduleRunRepository.findByScheduleIdAndPlannedAt(11L, now)).thenReturn(Optional.of(existing));

        assertNull(service.claimDueOccurrence(11L, now));
        verify(scheduleRunRepository, never()).saveAndFlush(any());
    }

    @Test
    void recoversExpiredClaimAndKeepsDeterministicKey() {
        ScheduleRun existing = ScheduleRun.builder()
                .id(101L).schedule(schedule).plannedAt(now)
                .status(ScheduleRunStatus.CLAIMED)
                .claimExpiresAt(now.minusSeconds(1))
                .build();
        when(scheduleRepository.findById(11L)).thenReturn(Optional.of(schedule));
        when(scheduleRunRepository.findByScheduleIdAndPlannedAt(11L, now)).thenReturn(Optional.of(existing));
        when(scheduleRunRepository.saveAndFlush(any(ScheduleRun.class))).thenAnswer(invocation -> invocation.getArgument(0));

        ScheduleRunService.ClaimedRun claim = service.claimDueOccurrence(11L, now);

        assertNotNull(claim);
        assertEquals("schedule:11:2026-09-01T10:00:00Z", claim.idempotencyKey());
        assertEquals(ScheduleRunStatus.CLAIMED, existing.getStatus());
        assertEquals(now.plusSeconds(120), existing.getClaimExpiresAt());
    }

    @Test
    void onceOccurrenceIsDisabledAfterRealSceneLink() {
        schedule.setRecurrenceType(ScheduleRecurrenceType.ONCE);
        ScheduleRun run = ScheduleRun.builder()
                .id(101L).schedule(schedule).plannedAt(now)
                .status(ScheduleRunStatus.CLAIMED)
                .build();
        SceneExecution execution = SceneExecution.builder().id(201L).status("PENDING").build();
        when(scheduleRunRepository.findForExecution(101L)).thenReturn(Optional.of(run));
        when(sceneExecutionRepository.findById(201L)).thenReturn(Optional.of(execution));
        when(scheduleRunRepository.save(any(ScheduleRun.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(scheduleRepository.save(any(Schedule.class))).thenAnswer(invocation -> invocation.getArgument(0));

        assertTrue(service.linkSceneExecutionAndAdvance(101L, 201L, now));

        assertEquals(ScheduleRunStatus.TRIGGERED, run.getStatus());
        assertSame(execution, run.getSceneExecution());
        assertNull(schedule.getNextRunAt());
        assertFalse(schedule.isEnabled());
    }
}
