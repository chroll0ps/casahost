package com.casahost.backend.auth.controller;

import com.casahost.backend.auth.dto.*;
import com.casahost.backend.auth.service.AuthService;
import com.casahost.backend.auth.service.ChallengeSseEmitterService;
import com.casahost.backend.common.security.AuthenticatedPrincipal;
import com.casahost.backend.common.security.AuthRateLimiter;
import com.casahost.backend.common.security.CorrelationIdFilter;
import com.casahost.backend.users.dto.OwnerProfileResponse;
import com.casahost.backend.users.service.OwnerProfileService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.List;
import java.util.Map;
import java.time.Duration;

@RestController
@RequestMapping("/api/auth/owner")
@RequiredArgsConstructor
@Slf4j
@Tag(name = "Owner Authentication", description = "Endpoints for passwordless QR web login, mobile activation PINs, trusted devices, and web sessions")
public class OwnerAuthController {

    private final AuthService authService;
    private final ChallengeSseEmitterService challengeSseEmitterService;
    private final OwnerProfileService ownerProfileService;
    private final AuthRateLimiter authRateLimiter;

    @Value("${casahost.auth.cookie.name:casahost_owner_session}")
    private String cookieName;

    @Value("${casahost.auth.cookie.secure:false}")
    private boolean cookieSecure;

    @Value("${casahost.auth.cookie.same-site:Lax}")
    private String cookieSameSite;

    @Value("${casahost.auth.cookie.max-age-seconds:604800}")
    private long cookieMaxAgeSeconds;

    @Value("${casahost.auth.web-temporary-code-trace:false}")
    private boolean webTemporaryCodeTraceEnabled;

    @GetMapping("/profile")
    @PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
    @Operation(summary = "Get Current Owner Profile", description = "Returns the authenticated owner's own profile only")
    public ResponseEntity<OwnerProfileResponse> getOwnerProfile(
            @AuthenticationPrincipal AuthenticatedPrincipal principal
    ) {
        return ResponseEntity.ok()
                .cacheControl(org.springframework.http.CacheControl.noStore())
                .body(ownerProfileService.getCurrentProfile(principal));
    }

    /**
     * Sets the six-digit personal PIN used to sign back into the Owner Mobile
     * app after a local logout.  This is deliberately separate from the
     * one-time activation PIN and the disabled Web Login PIN domain.
     */
    @PostMapping("/mobile-pin")
    @PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
    @Operation(summary = "Set Owner Mobile PIN", description = "Stores a BCrypt-protected personal mobile sign-in PIN for the authenticated Owner")
    public ResponseEntity<Map<String, String>> setOwnerMobilePin(
            @Valid @RequestBody OwnerMobilePinRequest request,
            @AuthenticationPrincipal AuthenticatedPrincipal principal
    ) {
        authService.setOwnerMobilePin(request.getPin(), principal, getCorrelationId());
        return ResponseEntity.ok(Map.of("message", "Mobile PIN saved"));
    }

    /**
     * Normal Owner Mobile sign-in for an already activated installation.
     * The email is only a lookup hint; the enrolled device fingerprint and
     * personal PIN must both match server-side records.  Responses contain
     * the same canonical bearer/refresh session contract as activation.
     */
    @PostMapping("/login")
    @Operation(summary = "Owner Mobile Login", description = "Authenticates an already activated Owner Mobile installation")
    public ResponseEntity<AuthResponse> ownerMobileLogin(
            @Valid @RequestBody OwnerMobileLoginRequest request,
            HttpServletRequest httpRequest
    ) {
        String clientIp = httpRequest.getRemoteAddr();
        authRateLimiter.check("owner-mobile-login:" + clientIp, 10, Duration.ofMinutes(1));
        return ResponseEntity.ok(authService.loginOwnerMobile(
                request, clientIp, httpRequest.getHeader("User-Agent"), getCorrelationId()));
    }

    private String getCorrelationId() {
        String cid = MDC.get(CorrelationIdFilter.MDC_CORRELATION_ID_KEY);
        return cid != null ? cid : "unknown";
    }

    // ==========================================
    // QR CHALLENGE LIFECYCLE
    // ==========================================

    @PostMapping("/challenges")
    @Operation(summary = "Initialize QR Web Login Challenge", description = "Generates a short-lived, opaque QR challenge for Owner Web")
    public ResponseEntity<OwnerChallengeInitResponse> initChallenge(
            @Valid @RequestBody(required = false) OwnerChallengeInitRequest initRequest,
            HttpServletRequest request
    ) {
        String clientIp = request.getRemoteAddr();
        authRateLimiter.check("challenge:init:" + clientIp, 20, Duration.ofMinutes(1));
        String userAgent = request.getHeader("User-Agent");
        OwnerChallengeInitResponse response = authService.initOwnerChallenge(
                initRequest != null ? initRequest.getMode() : null, clientIp, userAgent, getCorrelationId());
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "no-store").body(response);
    }

    @GetMapping("/challenges/{id}/status")
    @Operation(summary = "Get Challenge Status", description = "Polls current challenge lifecycle status")
    public ResponseEntity<OwnerChallengeStatusResponse> getChallengeStatus(
            @PathVariable String id,
            @RequestHeader(value = "X-Casahost-Browser-Token", required = false) String browserToken,
            HttpServletRequest request
    ) {
        authRateLimiter.check("challenge:status:" + request.getRemoteAddr(), 60, Duration.ofMinutes(1));
        OwnerChallengeStatusResponse response = authService.getChallengeStatus(id, browserToken);
        return ResponseEntity.ok(response);
    }

    @GetMapping(value = "/challenges/{id}/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    @Operation(summary = "Listen to Challenge SSE Stream", description = "Dedicated pre-auth channel delivering safe challenge status transitions (Zero tokens/secrets)")
    public SseEmitter streamChallengeEvents(
            @PathVariable String id,
            @RequestHeader(value = "X-Casahost-Browser-Token", required = false) String browserToken,
            HttpServletRequest request
    ) {
        authRateLimiter.check("challenge:events:" + request.getRemoteAddr(), 30, Duration.ofMinutes(1));
        authService.validateChallengeBrowserBinding(id, browserToken);
        return challengeSseEmitterService.createEmitter(id);
    }

    @GetMapping("/challenges/{id}/preview")
    @PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
    @Operation(summary = "Get QR Login Approval Preview", description = "Returns safe owner-bound challenge context and the canonical approval payload")
    public ResponseEntity<OwnerChallengePreviewResponse> getChallengePreview(
            @PathVariable String id,
            @AuthenticationPrincipal AuthenticatedPrincipal principal
    ) {
        return ResponseEntity.ok(authService.getChallengePreview(id, principal));
    }

    @PostMapping("/challenges/{id}/scanned")
    @PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
    @Operation(summary = "Mark Challenge Scanned", description = "Called when mobile camera scans QR code, binds challenge to authenticated owner and exact trusted device")
    public ResponseEntity<Map<String, String>> markScanned(
            @PathVariable String id,
            @Valid @RequestBody OwnerChallengeScanRequest scanRequest,
            @AuthenticationPrincipal AuthenticatedPrincipal principal
    ) {
        authRateLimiter.check("challenge:scanned:" + principal.getUserId(), 30, Duration.ofMinutes(1));
        authService.markChallengeScanned(id, scanRequest.getTrustedDeviceId(), principal, getCorrelationId());
        return ResponseEntity.ok(Map.of("message", "Challenge marked as scanned"));
    }

    @PostMapping("/challenges/{id}/temporary-code/bind")
    @PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
    @Operation(summary = "Bind Temporary Code Request", description = "Binds a temporary web sign-in request to the authenticated Owner device")
    public ResponseEntity<Map<String, String>> bindTemporaryCode(
            @PathVariable String id,
            @Valid @RequestBody OwnerChallengeScanRequest scanRequest,
            @AuthenticationPrincipal AuthenticatedPrincipal principal
    ) {
        authRateLimiter.check("temporary-code:bind:" + principal.getUserId(), 20, Duration.ofMinutes(1));
        authService.bindTemporaryCodeChallenge(id, scanRequest.getTrustedDeviceId(), principal, getCorrelationId());
        return ResponseEntity.ok(Map.of("message", "Temporary sign-in request connected"));
    }

    @PostMapping("/challenges/{id}/temporary-code")
    @PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
    @Operation(summary = "Generate Temporary Web Sign-In Code", description = "Generates a short-lived, one-time code for the bound browser request")
    public ResponseEntity<TemporaryCodeResponse> generateTemporaryCode(
            @PathVariable String id,
            @Valid @RequestBody TemporaryCodeGenerateRequest generateRequest,
            @AuthenticationPrincipal AuthenticatedPrincipal principal
    ) {
        authRateLimiter.check("temporary-code:generate:" + principal.getUserId(), 10, Duration.ofMinutes(10));
        TemporaryCodeResponse response = authService.generateTemporaryCode(id, generateRequest.getValiditySeconds(), principal, getCorrelationId());
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "no-store").body(response);
    }

    @GetMapping("/challenges/{id}/temporary-code")
    @PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
    @Operation(summary = "Get Temporary Code Status", description = "Returns safe status of the authenticated owner's temporary web sign-in code")
    public ResponseEntity<TemporaryCodeStatusResponse> temporaryCodeStatus(
            @PathVariable String id,
            @AuthenticationPrincipal AuthenticatedPrincipal principal
    ) {
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "no-store")
                .body(authService.getTemporaryCodeStatus(id, principal));
    }

    @PostMapping("/challenges/{id}/temporary-code/verify")
    @Operation(summary = "Verify Temporary Web Sign-In Code", description = "Consumes a browser-bound temporary code and establishes an HttpOnly session")
    public ResponseEntity<Map<String, Object>> verifyTemporaryCode(
            @PathVariable String id,
            @Valid @RequestBody TemporaryCodeVerifyRequest verifyRequest,
            @RequestHeader(value = "X-Casahost-Browser-Token", required = false) String browserToken,
            HttpServletRequest httpRequest,
            HttpServletResponse httpResponse
    ) {
        String clientIp = httpRequest.getRemoteAddr();
        authRateLimiter.check("temporary-code:verify:" + clientIp, 12, Duration.ofMinutes(1));
        Map<String, Object> result = authService.verifyTemporaryCode(id, verifyRequest.getCode(), browserToken,
                clientIp, httpRequest.getHeader("User-Agent"), getCorrelationId());
        String rawSessionToken = (String) result.get("rawSessionToken");
        UserSummaryDto user = (UserSummaryDto) result.get("user");
        ResponseCookie cookie = ResponseCookie.from(cookieName, rawSessionToken).httpOnly(true).secure(cookieSecure)
                .sameSite(cookieSameSite).path("/").maxAge(cookieMaxAgeSeconds).build();
        httpResponse.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
        if (webTemporaryCodeTraceEnabled) {
            log.info("[TEMP_CODE_TRACE] phase=S5_COOKIE_ATTACHED challengeId={} cookieName={} "
                            + "httpOnly=true secure={} sameSite={} path=/ maxAgeSeconds={}",
                    id, cookieName, cookieSecure, cookieSameSite, cookieMaxAgeSeconds);
        }
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "no-store")
                .body(Map.of("status", "AUTHENTICATED", "user", user));
    }

    @GetMapping("/web-login/capabilities")
    @Operation(summary = "Web Sign-In Capabilities", description = "Returns enabled safe Owner web sign-in methods")
    public ResponseEntity<Map<String, Boolean>> webLoginCapabilities() {
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
                .body(Map.of("temporaryCodeEnabled", authService.isWebTemporaryCodeEnabled()));
    }

    @PostMapping("/challenges/{id}/approve")
    @PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
    @Operation(summary = "Approve Challenge", description = "Approves QR challenge from bound trusted mobile device")
    public ResponseEntity<Map<String, String>> approveChallenge(
            @PathVariable String id,
            @RequestBody(required = false) OwnerChallengeApproveRequest request,
            @AuthenticationPrincipal AuthenticatedPrincipal principal,
            HttpServletRequest httpRequest
    ) {
        authRateLimiter.check("challenge:approve:" + (principal != null ? principal.getUserId() : "anonymous"), 10, Duration.ofMinutes(1));
        Long trustedDeviceId = request != null ? request.getTrustedDeviceId() : null;
        authService.approveOwnerChallenge(
                id, trustedDeviceId,
                request != null ? request.getApprovalPayload() : null,
                request != null && request.getSignature() != null ? request.getSignature() :
                        request != null ? request.getApprovalSignature() : null,
                principal,
                httpRequest.getRemoteAddr(), httpRequest.getHeader("User-Agent"), getCorrelationId()
        );
        return ResponseEntity.ok(Map.of("message", "Challenge approved successfully"));
    }

    @PutMapping("/trusted-devices/{id}/approval-key")
    @PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
    @Operation(summary = "Register Trusted Device Approval Key", description = "Binds an OS-protected public key to the authenticated owner's trusted device")
    public ResponseEntity<TrustedDeviceResponse> registerApprovalKey(
            @PathVariable Long id,
            @Valid @RequestBody ApprovalKeyRegistrationRequest request,
            @AuthenticationPrincipal AuthenticatedPrincipal principal
    ) {
        return ResponseEntity.ok(authService.registerApprovalKey(
                id, request.getApprovalPublicKey(), request.getApprovalKeyAlgorithm(), principal, getCorrelationId()));
    }

    @PostMapping("/challenges/{id}/reject")
    @PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
    @Operation(summary = "Reject Challenge", description = "Rejects QR challenge from bound trusted mobile device")
    public ResponseEntity<Map<String, Object>> rejectChallenge(
            @PathVariable String id,
            @AuthenticationPrincipal AuthenticatedPrincipal principal,
            HttpServletRequest httpRequest
    ) {
        authRateLimiter.check("challenge:reject:" + (principal != null ? principal.getUserId() : "anonymous"), 10, Duration.ofMinutes(1));
        Map<String, Object> response = authService.rejectOwnerChallenge(
                id, principal,
                httpRequest.getRemoteAddr(), httpRequest.getHeader("User-Agent"), getCorrelationId()
        );
        return ResponseEntity.ok(response);
    }

    @PostMapping("/challenges/{id}/consume")
    @Operation(summary = "Consume Approved Challenge", description = "Consumes approved challenge, issues Set-Cookie session, and returns user summary (Replay protected)")
    public ResponseEntity<Map<String, Object>> consumeChallenge(
            @PathVariable String id,
            @RequestHeader(value = "X-Casahost-Browser-Token", required = false) String browserToken,
            HttpServletRequest httpRequest,
            HttpServletResponse httpResponse
    ) {
        String clientIp = httpRequest.getRemoteAddr();
        authRateLimiter.check("challenge:consume:" + clientIp, 20, Duration.ofMinutes(1));
        String userAgent = httpRequest.getHeader("User-Agent");

        Map<String, Object> result = authService.consumeOwnerChallenge(id, browserToken, clientIp, userAgent, getCorrelationId());

        String rawSessionToken = (String) result.get("rawSessionToken");
        UserSummaryDto user = (UserSummaryDto) result.get("user");

        // Build secure HttpOnly production cookie
        ResponseCookie cookie = ResponseCookie.from(cookieName, rawSessionToken)
                .httpOnly(true)
                .secure(cookieSecure)
                .sameSite(cookieSameSite)
                .path("/")
                .maxAge(cookieMaxAgeSeconds)
                .build();

        httpResponse.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());

        // Cookie-only web authority. Never return a reusable bearer token.
        return ResponseEntity.ok(Map.of(
                "status", "AUTHENTICATED",
                "user", user
        ));
    }

    // ==========================================
    // PORTAL GATE & WEB LOGIN PIN
    // ==========================================

    @PostMapping("/portal-gate/invite/consume")
    @Operation(summary = "Consume Portal Invitation Reference", description = "Single-use consumption of opaque invitation reference, establishes short-lived HttpOnly Portal Gate context")
    public ResponseEntity<Map<String, Object>> consumeInvitation(
            @RequestParam String invitationReference,
            HttpServletRequest httpRequest,
            HttpServletResponse httpResponse
    ) {
        Map<String, Object> result = authService.consumePortalGateInvitation(
                invitationReference, httpRequest.getRemoteAddr(), httpRequest.getHeader("User-Agent"), getCorrelationId()
        );

        String gateToken = (String) result.get("preAuthGateToken");
        ResponseCookie gateCookie = ResponseCookie.from("casahost_portal_gate", gateToken)
                .httpOnly(true)
                .secure(cookieSecure)
                .sameSite(cookieSameSite)
                .path("/")
                .maxAge(3600) // 1 hour pre-auth portal gate lifetime
                .build();

        httpResponse.addHeader(HttpHeaders.SET_COOKIE, gateCookie.toString());

        return ResponseEntity.ok(Map.of(
                "status", "GATE_ESTABLISHED",
                "redirectUrl", "/login",
                "userId", result.get("userId"),
                "ownerFirstName", result.get("ownerFirstName") != null ? result.get("ownerFirstName") : ""
        ));
    }

    @GetMapping({"/portal-gate/status", "/portal-gate/verify"})
    @Operation(summary = "Get Portal Gate Status", description = "Verifies active pre-auth Portal Gate context before rendering PIN/QR login UI")
    public ResponseEntity<PortalGateResponse> getPortalGateStatus(
            @CookieValue(name = "casahost_portal_gate", required = false) String gateCookie,
            @RequestParam(required = false) String token
    ) {
        String tokenToVerify = gateCookie != null && !gateCookie.isBlank() ? gateCookie : token;
        PortalGateResponse response = authService.verifyPortalGateToken(tokenToVerify);
        return ResponseEntity.ok(response);
    }

    @PostMapping("/web-login-pin/generate")
    @Deprecated
    @PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
    @Operation(summary = "Deprecated Web Login PIN", description = "Legacy global Web Login PIN is disabled; use a challenge-bound temporary code")
    public ResponseEntity<WebLoginPinResponse> generateWebLoginPin(
            @Valid @RequestBody WebLoginPinGenerateRequest request,
            @AuthenticationPrincipal AuthenticatedPrincipal principal
    ) {
        if (principal == null || principal.getUserId() == null ||
                (request.getUserId() != null && !principal.getUserId().equals(request.getUserId()))) {
            throw new com.casahost.backend.common.exception.CustomException("Owner identity mismatch", org.springframework.http.HttpStatus.NOT_FOUND, "USER_NOT_FOUND");
        }
        authRateLimiter.check("web-pin:generate:" + principal.getUserId(), 3, Duration.ofMinutes(10));
        WebLoginPinResponse response = authService.generateOwnerWebLoginPin(request, getCorrelationId());
        return ResponseEntity.ok(response);
    }

    @PostMapping("/web-login-pin/verify")
    @Deprecated
    @Operation(summary = "Deprecated Web Login PIN", description = "Legacy global Web Login PIN is disabled; use QR or a challenge-bound temporary code")
    public ResponseEntity<Map<String, Object>> verifyWebLoginPin(
            @Valid @RequestBody WebLoginPinVerifyRequest request,
            HttpServletRequest httpRequest,
            HttpServletResponse httpResponse
    ) {
        String clientIp = httpRequest.getRemoteAddr();
        authRateLimiter.check("web-pin:verify:" + clientIp, 5, Duration.ofMinutes(1));
        String userAgent = httpRequest.getHeader("User-Agent");

        Map<String, Object> result = authService.verifyOwnerWebLoginPin(request, clientIp, userAgent, getCorrelationId());

        String rawSessionToken = (String) result.get("rawSessionToken");
        UserSummaryDto user = (UserSummaryDto) result.get("user");

        ResponseCookie cookie = ResponseCookie.from(cookieName, rawSessionToken)
                .httpOnly(true)
                .secure(cookieSecure)
                .sameSite(cookieSameSite)
                .path("/")
                .maxAge(cookieMaxAgeSeconds)
                .build();

        httpResponse.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());

        return ResponseEntity.ok(Map.of(
                "status", "AUTHENTICATED",
                "user", user
        ));
    }

    // ==========================================
    // ACTIVATION PIN & TRUSTED DEVICES
    // ==========================================

    @PostMapping("/activation/provision")
    @PreAuthorize("hasAnyRole('ADMIN', 'SUPER_ADMIN', 'OPERATIONS_ADMIN', 'TECHNICAL_ADMIN')")
    @Operation(summary = "Provision Activation PIN", description = "Generates a 6-digit activation PIN for initial mobile phone enrollment")
    public ResponseEntity<ActivationPinResponse> provisionPin(@Valid @RequestBody ActivationPinRequest request) {
        ActivationPinResponse response = authService.provisionActivationPin(request.getUserId(), getCorrelationId());
        return ResponseEntity.ok(response);
    }

    @PostMapping("/activation/verify")
    @Operation(summary = "Verify PIN & Enroll Device", description = "Validates 6-digit PIN, registers trusted device, and issues authenticated mobile session tokens")
    public ResponseEntity<OwnerActivationResponse> verifyActivation(
            @Valid @RequestBody ActivationVerifyRequest request,
            HttpServletRequest httpRequest
    ) {
        authRateLimiter.check("activation:verify:" + httpRequest.getRemoteAddr(), 5, Duration.ofMinutes(1));
        OwnerActivationResponse response = authService.verifyAndEnrollTrustedDevice(
                request, httpRequest.getRemoteAddr(), httpRequest.getHeader("User-Agent"), getCorrelationId()
        );
        return ResponseEntity.ok(response);
    }

    @GetMapping("/trusted-devices")
    @PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
    @Operation(summary = "List Trusted Devices", description = "Lists registered mobile devices for owner")
    public ResponseEntity<List<TrustedDeviceResponse>> listTrustedDevices(
            @AuthenticationPrincipal AuthenticatedPrincipal principal
    ) {
        return ResponseEntity.ok(authService.listTrustedDevices(principal));
    }

    @DeleteMapping("/trusted-devices/{id}")
    @PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
    @Operation(summary = "Revoke Trusted Device", description = "Revokes a registered trusted mobile device")
    public ResponseEntity<Map<String, String>> revokeTrustedDevice(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedPrincipal principal
    ) {
        authService.revokeTrustedDevice(principal, id, getCorrelationId());
        return ResponseEntity.ok(Map.of("message", "Trusted device revoked successfully"));
    }

    // ==========================================
    // WEB SESSIONS
    // ==========================================

    @GetMapping("/sessions")
    @PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
    @Operation(summary = "List Web Sessions", description = "Lists active web browser sessions for owner")
    public ResponseEntity<List<WebSessionResponse>> listSessions(
            @AuthenticationPrincipal AuthenticatedPrincipal principal
    ) {
        return ResponseEntity.ok(authService.listActiveSessions(principal));
    }

    @DeleteMapping("/sessions/{id}")
    @PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
    @Operation(summary = "Revoke Web Session", description = "Terminates an active web session")
    public ResponseEntity<Map<String, String>> revokeSession(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedPrincipal principal
    ) {
        authService.revokeSession(principal, id, getCorrelationId());
        return ResponseEntity.ok(Map.of("message", "Web session revoked successfully"));
    }
}
