package com.casahost.backend.auth.dto;

import com.casahost.backend.auth.entity.DeviceEnrollmentStatus;
import com.casahost.backend.auth.entity.DeviceType;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TrustedDeviceResponse {
    private Long id;
    private Long userId;
    private String deviceName;
    private DeviceType deviceType;
    private DeviceEnrollmentStatus status;
    private LocalDateTime enrolledAt;
    private LocalDateTime lastActiveAt;
    private LocalDateTime revokedAt;
    private String approvalKeyId;
    private String approvalKeyAlgorithm;
    private LocalDateTime approvalKeyRegisteredAt;
}
