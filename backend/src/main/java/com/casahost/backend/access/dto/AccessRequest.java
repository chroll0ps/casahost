package com.casahost.backend.access.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;
import java.time.LocalDateTime;

@Data
public class AccessRequest {
    @NotBlank(message = "Access type is required (e.g. PERMANENT, TEMPORARY, GUEST, PROVIDER)")
    private String type;

    private String tokenOrCode;
    private String status;
    private LocalDateTime expiresAt;

    @NotNull(message = "User ID is required")
    private Long userId;

    @NotNull(message = "Housing ID is required")
    private Long housingId;
}
