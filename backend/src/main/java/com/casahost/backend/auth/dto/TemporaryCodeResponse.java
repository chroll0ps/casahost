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
public class TemporaryCodeResponse {
    private String challengeId;
    /** The raw code is present only in the authenticated generate response. */
    private String code;
    private LocalDateTime expiresAt;
    private Integer validitySeconds;
    private String status;
}
