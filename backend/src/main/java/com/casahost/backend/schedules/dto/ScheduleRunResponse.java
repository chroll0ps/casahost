package com.casahost.backend.schedules.dto;

import com.casahost.backend.schedules.entity.ScheduleRunStatus;
import lombok.Builder;
import lombok.Value;

import java.time.Instant;

/** Owner-facing durable schedule occurrence history item/detail. */
@Value
@Builder
public class ScheduleRunResponse {
    Long id;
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
