package com.casahost.backend.schedules.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

@Getter
@Setter
@NoArgsConstructor
@EqualsAndHashCode(callSuper = true)
public class UpdateScheduleRequest extends CreateScheduleRequest {
    @NotNull
    @PositiveOrZero
    private Long version;
}
