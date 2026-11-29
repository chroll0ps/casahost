package com.casahost.backend.auth.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import lombok.Data;

/** Request used once, immediately after activation, to set the Owner Mobile PIN. */
@Data
public class OwnerMobilePinRequest {
    @NotBlank
    @Pattern(regexp = "\\d{6}", message = "Mobile PIN must be exactly 6 digits")
    private String pin;
}
