package com.casahost.backend.schedules.dto;

import lombok.Builder;
import lombok.Value;

import java.time.Instant;

/**
 * Stable, owner-safe snapshot of the schedule fields that can change while a
 * schedule is being managed or advanced by the scheduler.
 */
@Value
@Builder
public class ScheduleChangedEvent {
    Long scheduleId;
    Long propertyId;
    String name;
    boolean enabled;
    Instant nextRunAt;
    Instant lastRunAt;
    Long version;
    Instant updatedAt;
    Instant archivedAt;
}
