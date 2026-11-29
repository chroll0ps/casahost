package com.casahost.backend.permissions.dto;

import com.casahost.backend.permissions.entity.PermissionEffect;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AdminUserDeviceCommandPermissionResponse {
    private Long id;
    private String capabilityCode;
    private PermissionEffect effect;
    private Instant createdAt;
    private Instant updatedAt;
}
