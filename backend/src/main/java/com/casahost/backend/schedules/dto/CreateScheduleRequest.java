package com.casahost.backend.schedules.dto;

import com.casahost.backend.schedules.entity.ScheduleRecurrenceType;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class CreateScheduleRequest {
    @NotNull
    private Long propertyId;

    @NotNull
    private Long sceneId;

    @NotBlank
    @Size(max = 120)
    private String name;

    @Size(max = 1000)
    private String description;

    @Size(max = 50)
    private String iconKey;

    @NotNull
    private Boolean enabled = Boolean.TRUE;

    @NotBlank
    @Size(max = 64)
    private String timezone;

    @NotNull
    private ScheduleRecurrenceType recurrenceType;

    @NotNull
    private LocalTime localTime;

    @NotNull
    private LocalDate startDate;

    private LocalDate endDate;

    @Size(max = 7)
    private List<DayOfWeek> daysOfWeek = new ArrayList<>();
}
