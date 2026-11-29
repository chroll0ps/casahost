package com.casahost.backend.auth.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class OwnerChallengeInitResponse {
    private String challengeId;
    private String qrPayload;
    /** Short-lived browser-only authority. Never embed this value in the QR payload. */
    private String browserToken;
    private LocalDateTime expiresAt;
}
