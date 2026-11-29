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
public class TemporaryCodeStatusResponse {
    private String challengeId;
    private String status;
    private LocalDateTime expiresAt;
    private Integer validitySeconds;
}
