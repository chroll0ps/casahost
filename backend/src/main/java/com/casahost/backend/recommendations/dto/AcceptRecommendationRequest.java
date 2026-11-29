package com.casahost.backend.recommendations.dto;

import com.casahost.backend.schedules.entity.ScheduleRecurrenceType;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;

/** Explicit Owner confirmation payload for the existing Schedule domain. */
public record AcceptRecommendationRequest(
        @NotNull Long sceneId,
        @NotBlank @Size(max = 120) String name,
        @NotBlank @Size(max = 64) String timezone,
        @NotNull ScheduleRecurrenceType recurrenceType,
        @NotNull LocalTime localTime,
        @NotNull LocalDate startDate,
        LocalDate endDate,
        @Size(max = 7) List<DayOfWeek> daysOfWeek) {
}
