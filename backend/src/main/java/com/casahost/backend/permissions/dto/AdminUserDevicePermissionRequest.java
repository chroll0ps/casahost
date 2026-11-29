package com.casahost.backend.permissions.dto;

import com.casahost.backend.permissions.entity.PermissionEffect;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AdminUserDevicePermissionRequest {
    @NotNull(message = "viewEffect is required")
    private PermissionEffect viewEffect;

    @NotNull(message = "controlEffect is required")
    private PermissionEffect controlEffect;

    private Instant validFrom;
    private Instant validUntil;

    private List<AdminUserDeviceCommandPermissionRequest> commandOverrides;
}
