package com.casahost.backend.auth.controller;

import com.casahost.backend.auth.dto.WebSessionResponse;
import com.casahost.backend.auth.service.AuthService;
import com.casahost.backend.common.security.AuthenticatedPrincipal;
import com.casahost.backend.common.security.AuthRateLimiter;
import com.casahost.backend.common.security.CorrelationIdFilter;
import lombok.RequiredArgsConstructor;
import org.slf4j.MDC;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.time.Duration;

/** Canonical principal-scoped session API for the future Security Sessions UI. */
@RestController
@RequestMapping("/api/owner/security/sessions")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
public class OwnerSecuritySessionController {

    private final AuthService authService;
    private final AuthRateLimiter authRateLimiter;

    private String correlationId() {
        String value = MDC.get(CorrelationIdFilter.MDC_CORRELATION_ID_KEY);
        return value == null ? "unknown" : value;
    }

    @GetMapping
    public ResponseEntity<List<WebSessionResponse>> list(
            @AuthenticationPrincipal AuthenticatedPrincipal principal) {
        return ResponseEntity.ok(authService.listActiveSessions(principal));
    }

    @GetMapping("/{id}")
    public ResponseEntity<WebSessionResponse> detail(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedPrincipal principal) {
        return ResponseEntity.ok(authService.getSession(principal, id));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Map<String, String>> revoke(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedPrincipal principal) {
        authService.revokeSession(principal, id, correlationId());
        return ResponseEntity.ok(Map.of("message", "Session revoked successfully"));
    }

    @PostMapping("/revoke-others")
    public ResponseEntity<Map<String, Object>> revokeOthers(
            @AuthenticationPrincipal AuthenticatedPrincipal principal) {
        authRateLimiter.check("revoke-others:" + principal.getUserId(), 10, Duration.ofMinutes(1));
        int revoked = authService.revokeOtherSessions(principal, correlationId());
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("message", "Other sessions revoked successfully");
        response.put("revokedCount", revoked);
        return ResponseEntity.ok(response);
    }
}
