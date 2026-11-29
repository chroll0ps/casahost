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
public class EntitlementResponse {
    private Long id;
    private Long userId;
    private String tenantId;
    private EntitlementStatus status;
    private String invitationReference;
    private String invitationStatus;
    private LocalDateTime invitationConsumedAt;
    private LocalDateTime expiresAt;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
