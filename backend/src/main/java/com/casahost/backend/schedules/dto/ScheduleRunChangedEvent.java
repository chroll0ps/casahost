package com.casahost.backend.schedules.dto;

import com.casahost.backend.schedules.entity.ScheduleRunStatus;
import lombok.Builder;
import lombok.Value;

import java.time.Instant;

/** Owner-facing, durable snapshot of one scheduler occurrence. */
@Value
@Builder
public class ScheduleRunChangedEvent {
    Long scheduleRunId;
    Long scheduleId;
    String scheduleName;
    Long propertyId;
    String propertyName;
    Instant plannedAt;
    Instant claimedAt;
    Instant startedAt;
    Instant completedAt;
    ScheduleRunStatus status;
    Long sceneExecutionId;
    String failureCode;
    String failureMessage;
    Instant createdAt;
    Instant updatedAt;
}
