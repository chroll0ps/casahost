package com.casahost.backend.auth.dto;

import com.casahost.backend.auth.entity.SessionStatus;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class WebSessionResponse {
    private Long id;
    private Long userId;
    private String clientType;
    private String platform;
    private Long trustedDeviceId;
    private String clientIp;
    private String userAgent;
    private SessionStatus status;
    private LocalDateTime createdAt;
    private LocalDateTime lastSeenAt;
    private LocalDateTime expiresAt;
    private LocalDateTime revokedAt;
    private boolean currentSession;
}
