package com.casahost.backend.guestaccess.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class CreateAccessPassRequest {
    @NotNull
    private Long guestId;

    @NotNull
    private Instant validFrom;

    @NotNull
    private Instant validUntil;

    @Min(1)
    private Long maxUses;

    @NotEmpty
    @Size(max = 50)
    @Valid
    private List<@NotNull Long> accessPointIds = new ArrayList<>();
}
