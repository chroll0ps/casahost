package com.casahost.backend.auth.controller;

import com.casahost.backend.auth.dto.AdminLoginRequest;
import com.casahost.backend.auth.dto.AdminLoginResponse;
import com.casahost.backend.auth.service.AuthService;
import com.casahost.backend.common.security.AuthenticatedPrincipal;
import com.casahost.backend.common.security.CorrelationIdFilter;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.slf4j.MDC;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
@Tag(name = "Admin Authentication", description = "Endpoints for Admin Desktop enterprise login and session validation")
public class AdminAuthController {

    private final AuthService authService;

    @Value("${casahost.auth.cookie.name:casahost_owner_session}")
    private String cookieName;

    @Value("${casahost.auth.cookie.secure:false}")
    private boolean cookieSecure;

    private String getCorrelationId() {
        String cid = MDC.get(CorrelationIdFilter.MDC_CORRELATION_ID_KEY);
        return cid != null ? cid : "unknown";
    }

    @PostMapping("/admin/login")
    @Operation(summary = "Admin Desktop Login", description = "Authenticates administrative users and returns access/refresh JWT tokens with tenant contexts")
    public ResponseEntity<AdminLoginResponse> adminLogin(
            @Valid @RequestBody AdminLoginRequest request,
            HttpServletRequest httpRequest
    ) {
        String clientIp = httpRequest.getRemoteAddr();
        String userAgent = httpRequest.getHeader("User-Agent");
        AdminLoginResponse response = authService.adminLogin(request, clientIp, userAgent, getCorrelationId());
        return ResponseEntity.ok(response);
    }

    @GetMapping("/me")
    @Operation(summary = "Get Current Authenticated Principal", description = "Returns active user profile, platform role, and tenant memberships")
    public ResponseEntity<Map<String, Object>> getPrincipalDetails(
            @AuthenticationPrincipal AuthenticatedPrincipal principal
    ) {
        if (principal == null) {
            return ResponseEntity.status(401).build();
        }
        Map<String, Object> details = authService.getCurrentPrincipalDetails(principal);
        return ResponseEntity.ok(details);
    }

    @PostMapping("/admin/entitlements")
    @Operation(summary = "Provision Owner Portal Entitlement", description = "Admin endpoint to provision, update, or approve Owner Portal access entitlement")
    public ResponseEntity<com.casahost.backend.auth.dto.EntitlementResponse> provisionEntitlement(
            @Valid @RequestBody com.casahost.backend.auth.dto.EntitlementProvisionRequest request
    ) {
        com.casahost.backend.auth.dto.EntitlementResponse response = authService.provisionOwnerEntitlement(request, getCorrelationId());
        return ResponseEntity.ok(response);
    }

    @PostMapping("/logout")
    @org.springframework.security.access.prepost.PreAuthorize("isAuthenticated()")
    @Operation(summary = "Logout Admin Session", description = "Invalidates active session")
    public ResponseEntity<Map<String, String>> logout(
            HttpServletRequest request,
            HttpServletResponse response,
            @AuthenticationPrincipal AuthenticatedPrincipal principal
    ) {
        // Revoke the canonical session regardless of whether this request was
        // authenticated with a bearer token (mobile/desktop) or the owner
        // browser cookie. The principal carries the authoritative session id.
        authService.logoutCurrentSession(principal, getCorrelationId());
        if (request.getCookies() != null) {
            for (jakarta.servlet.http.Cookie cookie : request.getCookies()) {
                if (cookieName.equals(cookie.getName())) {
                    authService.logoutCookieSession(cookie.getValue(), principal, getCorrelationId());
                }
            }
        }
        response.addHeader(HttpHeaders.SET_COOKIE, ResponseCookie.from(cookieName, "")
                .httpOnly(true).secure(cookieSecure).sameSite("Lax").path("/").maxAge(0).build().toString());
        return ResponseEntity.ok(Map.of("message", "Logged out successfully"));
    }
}
