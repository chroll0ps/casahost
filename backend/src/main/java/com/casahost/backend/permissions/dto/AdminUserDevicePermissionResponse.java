package com.casahost.backend.permissions.dto;

import com.casahost.backend.permissions.entity.PermissionEffect;
import com.casahost.backend.permissions.entity.PermissionStatus;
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
public class AdminUserDevicePermissionResponse {
    private Long id;
    private Long userId;
    private String userEmail;
    private Long controllableDeviceId;
    private String deviceKey;
    private String deviceDisplayName;
    private PermissionEffect viewEffect;
    private PermissionEffect controlEffect;
    private PermissionStatus status;
    private Instant validFrom;
    private Instant validUntil;
    private Long createdByAdminId;
    private Instant createdAt;
    private Instant updatedAt;
    private List<AdminUserDeviceCommandPermissionResponse> commandOverrides;
}
