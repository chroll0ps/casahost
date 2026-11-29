package com.casahost.backend.auth.dto;

import com.casahost.backend.auth.entity.ChallengeStatus;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

/** Safe, owner-bound preview plus the canonical string the device must sign. */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class OwnerChallengePreviewResponse {
    private String challengeId;
    private ChallengeStatus status;
    private LocalDateTime createdAt;
    private LocalDateTime expiresAt;
    private Long trustedDeviceId;
    private String trustedDeviceName;
    private String approvalKeyId;
    private String approvalPayload;
}
