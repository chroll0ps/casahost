package com.casahost.backend.auth.dto;

import com.casahost.backend.auth.entity.EntitlementStatus;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class EntitlementProvisionRequest {
    @NotNull(message = "userId is required")
    private Long userId;

    private String tenantId;

    private EntitlementStatus status;
}
