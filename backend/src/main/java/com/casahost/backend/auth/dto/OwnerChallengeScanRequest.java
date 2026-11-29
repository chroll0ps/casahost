package com.casahost.backend.auth.dto;

import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class OwnerChallengeScanRequest {
    @NotNull(message = "Trusted device ID is required")
    private Long trustedDeviceId;
}