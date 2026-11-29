package com.casahost.backend.auth.dto;

import com.casahost.backend.auth.entity.EntitlementStatus;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PortalGateResponse {
    private boolean valid;
    private EntitlementStatus status;
    private Long userId;
    private String ownerFirstName;
    private String ownerLastName;
    private String message;
    private LocalDateTime expiresAt;
}
