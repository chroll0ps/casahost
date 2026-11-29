package com.casahost.backend.permissions.dto;

import com.casahost.backend.permissions.entity.PermissionEffect;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AdminUserDeviceCommandPermissionRequest {
    @NotBlank(message = "capabilityCode is required")
    private String capabilityCode;

    @NotNull(message = "effect is required")
    private PermissionEffect effect;
}
