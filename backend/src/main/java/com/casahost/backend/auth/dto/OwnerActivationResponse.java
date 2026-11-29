package com.casahost.backend.auth.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class OwnerActivationResponse {
    private TrustedDeviceResponse trustedDevice;
    private AuthResponse auth;
}