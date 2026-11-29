package com.casahost.backend.auth.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

/** Principal lookup plus the Owner Mobile PIN and already enrolled device. */
@Data
public class OwnerMobileLoginRequest {
    @NotBlank
    @Email
    private String email;

    @NotBlank
    @Pattern(regexp = "\\d{6}", message = "Mobile PIN must be exactly 6 digits")
    private String pin;

    @NotBlank
    @Size(max = 200)
    private String credentialFingerprint;
}
