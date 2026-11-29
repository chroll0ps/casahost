package com.casahost.backend.schedules.dto;

import com.casahost.backend.schedules.entity.ScheduleRecurrenceType;
import lombok.Builder;
import lombok.Value;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;

@Value
@Builder
public class ScheduleSummaryResponse {
    Long id;
    Long propertyId;
    String propertyName;
    Long sceneId;
    String sceneName;
    String sceneIconKey;
    int sceneActionCount;
    String name;
    String description;
    String iconKey;
    boolean enabled;
    String timezone;
    ScheduleRecurrenceType recurrenceType;
    LocalTime localTime;
    LocalDate startDate;
    LocalDate endDate;
    List<DayOfWeek> daysOfWeek;
    Instant nextRunAt;
    Instant lastRunAt;
    Long version;
    Instant createdAt;
    Instant updatedAt;
}
