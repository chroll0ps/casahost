package com.casahost.backend.permissions.dto;

import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PermissionSimulationRequest {
    @NotNull(message = "userId is required")
    private Long userId;

    @NotNull(message = "controllableDeviceId is required")
    private Long controllableDeviceId;

    private String capabilityCode; // Optional: evaluate specific command if provided
}
