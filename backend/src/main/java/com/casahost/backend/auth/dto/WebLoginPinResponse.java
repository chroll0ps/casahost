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
public class WebLoginPinResponse {
    private Long userId;
    private String pin;
    private LocalDateTime expiresAt;
    private int maxAttempts;
    private int ttlSeconds;
}
