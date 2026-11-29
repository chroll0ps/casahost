package com.casahost.backend.access.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import java.time.LocalDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AccessResponse {
    private Long id;
    private String type;
    private String tokenOrCode;
    private String status;
    private LocalDateTime expiresAt;
    private Long userId;
    private Long housingId;
    private LocalDateTime createdAt;
}
