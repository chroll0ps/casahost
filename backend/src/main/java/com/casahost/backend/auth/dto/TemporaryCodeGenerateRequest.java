package com.casahost.backend.auth.dto;

import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class TemporaryCodeGenerateRequest {
    @NotNull(message = "Validity is required")
    private Integer validitySeconds;
}
