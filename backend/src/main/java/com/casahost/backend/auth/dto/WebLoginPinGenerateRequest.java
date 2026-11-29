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
public class WebLoginPinGenerateRequest {
    @NotNull(message = "userId is required")
    private Long userId;

    private Long trustedDeviceId;

    private String deviceSignature;
}
