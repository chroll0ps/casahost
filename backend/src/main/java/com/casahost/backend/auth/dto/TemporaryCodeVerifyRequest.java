package com.casahost.backend.auth.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class TemporaryCodeVerifyRequest {
    @NotBlank(message = "Code is required")
    @Pattern(regexp = "^[0-9]{8}$", message = "Code must contain eight digits")
    private String code;
}
