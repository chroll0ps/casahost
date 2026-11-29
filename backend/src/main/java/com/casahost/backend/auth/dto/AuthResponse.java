package com.casahost.backend.auth.dto;

import com.casahost.backend.users.dto.UserResponse;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AuthResponse {
    private String token;
    private String refreshToken;
    private UserResponse user;
    /** Present for Owner Mobile sign-in so the enrolled device can be
     * restored after a deliberate local logout. */
    private Long trustedDeviceId;
}
