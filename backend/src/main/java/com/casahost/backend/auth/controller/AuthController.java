package com.casahost.backend.auth.controller;

import com.casahost.backend.auth.dto.AuthResponse;
import com.casahost.backend.auth.dto.LoginRequest;
import com.casahost.backend.auth.dto.RefreshTokenRequest;
import com.casahost.backend.auth.dto.RegisterRequest;
import com.casahost.backend.auth.service.AuthService;
import com.casahost.backend.common.response.ApiResponse;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.common.security.AuthRateLimiter;
import com.casahost.backend.users.dto.UserResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.http.ResponseEntity;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.time.Duration;

@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
@Tag(name = "Authentication", description = "Endpoints for user authentication and authorization")
public class AuthController {

    private final AuthService authService;
    private final AuthRateLimiter authRateLimiter;

    @PostMapping("/login")
    @Deprecated
    @Operation(summary = "Legacy password login disabled", description = "The Owner Web platform uses Secure QR or a challenge-bound Temporary Code. This legacy bearer-token route is intentionally unavailable.")
    public ResponseEntity<ApiResponse<AuthResponse>> login(
            @Valid @RequestBody LoginRequest request,
            HttpServletRequest httpRequest
    ) {
        // Do not issue bearer credentials to the deprecated browser password
        // flow. Keeping a typed terminal response makes stale clients fail
        // closed while preserving an explicit migration signal for operators.
        authRateLimiter.check("legacy-login:" + httpRequest.getRemoteAddr(), 10, Duration.ofMinutes(1));
        throw new CustomException(
                "This sign-in method is no longer available. Use Secure QR or a Temporary Code.",
                HttpStatus.GONE,
                "LEGACY_AUTH_DISABLED"
        );
    }

    @PostMapping("/register")
    @Operation(summary = "Register a new user profile")
    public ResponseEntity<ApiResponse<UserResponse>> register(@Valid @RequestBody RegisterRequest request) {
        UserResponse response = authService.register(request);
        return ResponseEntity.ok(ApiResponse.success(response, "User registered successfully"));
    }

    /**
     * Resolves Spring's deferred CSRF token so CookieCsrfTokenRepository emits
     * the browser-readable XSRF-TOKEN cookie for authenticated web sessions.
     * The token is intentionally not returned in the response body.
     */
    @GetMapping("/csrf")
    @PreAuthorize("isAuthenticated()")
    @Operation(summary = "Initialize browser CSRF protection", description = "Issues the browser CSRF cookie without returning authentication credentials")
    public ResponseEntity<Void> csrf(CsrfToken csrfToken) {
        if (csrfToken != null) {
            csrfToken.getToken();
        }
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/refresh-token")
    @Operation(summary = "Renew access token using refresh token")
    public ResponseEntity<ApiResponse<AuthResponse>> refreshToken(
            @Valid @RequestBody RefreshTokenRequest request,
            HttpServletRequest httpRequest) {
        authRateLimiter.check("refresh:" + httpRequest.getRemoteAddr(), 20, Duration.ofMinutes(1));
        AuthResponse response = authService.refreshToken(request.getRefreshToken());
        return ResponseEntity.ok(ApiResponse.success(response, "Token refreshed successfully"));
    }
}
