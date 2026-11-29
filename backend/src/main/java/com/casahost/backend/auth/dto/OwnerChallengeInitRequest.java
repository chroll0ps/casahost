package com.casahost.backend.auth.dto;

import jakarta.validation.constraints.Pattern;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/** Optional challenge mode. Omitting it preserves the QR approval flow. */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class OwnerChallengeInitRequest {
    @Pattern(regexp = "(?i)QR|TEMPORARY_CODE", message = "Unsupported challenge mode")
    private String mode;
}
