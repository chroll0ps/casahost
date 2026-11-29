package com.casahost.backend.guestaccess.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class UpdateAccessPointRequest {
    @NotBlank
    @Size(max = 120)
    private String displayName;

    private Long roomId;

    @NotNull
    private Long deviceId;
}
