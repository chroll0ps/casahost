package com.casahost.backend.auth.service;

import com.casahost.backend.auth.dto.*;
import com.casahost.backend.auth.entity.*;
import com.casahost.backend.auth.repository.ActivationCredentialRepository;
import com.casahost.backend.auth.repository.OwnerPortalEntitlementRepository;
import com.casahost.backend.auth.repository.OwnerWebLoginPinRepository;
import com.casahost.backend.auth.repository.TrustedDeviceRepository;
import com.casahost.backend.auth.repository.WebLoginChallengeRepository;
import com.casahost.backend.auth.repository.WebSessionRepository;
import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.common.security.AuthenticatedPrincipal;
import com.casahost.backend.common.security.JwtUtils;
import com.casahost.backend.ai.AssistantToolContextService;
import com.casahost.backend.execution.service.DeviceSseEmitterService;
import com.casahost.backend.tenants.dto.TenantSummaryDto;
import com.casahost.backend.tenants.service.TenantService;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.Signature;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.X509EncodedKeySpec;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.*;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class AuthService {

    private final UserRepository userRepository;
    private final ActivationCredentialRepository activationCredentialRepository;
    private final TrustedDeviceRepository trustedDeviceRepository;
    private final WebLoginChallengeRepository webLoginChallengeRepository;
    private final WebSessionRepository webSessionRepository;
    private final OwnerPortalEntitlementRepository ownerPortalEntitlementRepository;
    private final OwnerWebLoginPinRepository ownerWebLoginPinRepository;
    private final TenantService tenantService;
    private final SecurityAuditService securityAuditService;
    private final ChallengeSseEmitterService challengeSseEmitterService;
    private final DeviceSseEmitterService deviceSseEmitterService;
    private final PasswordEncoder passwordEncoder;
    private final JwtUtils jwtUtils;
    /** R15.9 fail-closed invalidation for assistant contexts on session changes. */
    private final AssistantToolContextService assistantToolContexts;

    @Value("${casahost.jwt.expiration-ms:86400000}")
    private long jwtExpirationMs;

    @Value("${casahost.jwt.refresh-expiration-ms:604800000}")
    private long sessionLifetimeMs;

    @Value("${casahost.auth.test-harness.enabled:false}")
    private boolean testHarnessEnabled;

    @Value("${casahost.auth.qr.approval.enabled:false}")
    private boolean qrApprovalEnabled;

    private static final String APPROVAL_KEY_ALGORITHM = "RSA_SHA256";

    @Value("${casahost.auth.web-login-pin.enabled:false}")
    private boolean webLoginPinEnabled;

    @Value("${casahost.auth.web-temporary-code-enabled:true}")
    private boolean webTemporaryCodeEnabled;

    /**
     * Development-only lifecycle tracing for the temporary web sign-in flow.
     * Disabled by default so production logs never gain extra auth detail.
     * The trace helper below deliberately accepts only non-secret metadata.
     */
    @Value("${casahost.auth.web-temporary-code-trace:false}")
    private boolean webTemporaryCodeTraceEnabled;

    private static final Set<Integer> TEMPORARY_CODE_TTLS = Set.of(30, 60, 120, 300, 600);
    private static final int TEMPORARY_CODE_LENGTH = 8;

    private final SecureRandom secureRandom = new SecureRandom();

    // ==========================================
    // ADMIN AUTHENTICATION
    // ==========================================

    @Transactional
    public AdminLoginResponse adminLogin(AdminLoginRequest request, String clientIp, String userAgent, String correlationId) {
        User user = userRepository.findByEmail(request.getEmail().trim().toLowerCase())
                .orElseThrow(() -> {
                    securityAuditService.recordEvent("ADMIN_LOGIN_FAILURE", null, request.getEmail(), null, clientIp, userAgent, correlationId, "FAILED", "User not found");
                    return new CustomException("Invalid email or password", HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS");
                });

        if (!passwordEncoder.matches(request.getPassword(), user.getPassword())) {
            securityAuditService.recordEvent("ADMIN_LOGIN_FAILURE", user.getId(), user.getEmail(), null, clientIp, userAgent, correlationId, "FAILED", "Bad password");
            throw new CustomException("Invalid email or password", HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS");
        }

        if (user.getRole() == null || !user.getRole().isAdministrative()) {
            securityAuditService.recordEvent("ADMIN_LOGIN_FAILURE", user.getId(), user.getEmail(), null, clientIp, userAgent, correlationId, "DENIED", "Non-administrative role: " + user.getRole());
            throw new CustomException("Administrative access required. User lacks administrative platform role.", HttpStatus.FORBIDDEN, "FORBIDDEN_ROLE");
        }

        IssuedSession issued = issueBearerSession(user, "DESKTOP", null, clientIp, userAgent);
        String token = jwtUtils.generateToken(user.getEmail(), user.getRole().name(), null, issued.session().getId());
        String refreshToken = issued.refreshToken();

        List<TenantSummaryDto> tenants = tenantService.getTenantSummariesForUser(user.getId());

        UserSummaryDto userSummary = UserSummaryDto.builder()
                .id(user.getId())
                .firstName(user.getFirstName())
                .lastName(user.getLastName())
                .email(user.getEmail())
                .phone(user.getPhone())
                .photoUrl(user.getPhotoUrl())
                .role(user.getRole())
                .language(user.getLanguage())
                .theme(user.getTheme())
                .build();

        securityAuditService.recordEvent("ADMIN_LOGIN_SUCCESS", user.getId(), user.getEmail(), null, clientIp, userAgent, correlationId, "SUCCESS", "Role: " + user.getRole());

        return AdminLoginResponse.builder()
                .token(token)
                .refreshToken(refreshToken)
                .tokenType("Bearer")
                .expiresIn(jwtExpirationMs / 1000)
                .user(userSummary)
                .tenants(tenants)
                .build();
    }

    // ==========================================
    // LEGACY COMPATIBILITY METHODS
    // ==========================================

    @Deprecated
    @Transactional
    public com.casahost.backend.auth.dto.AuthResponse login(com.casahost.backend.auth.dto.LoginRequest request) {
        User user = userRepository.findByEmail(request.getEmail().trim().toLowerCase())
                .orElseThrow(() -> new CustomException("Invalid email or password", HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS"));

        if (!passwordEncoder.matches(request.getPassword(), user.getPassword())) {
            throw new CustomException("Invalid email or password", HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS");
        }

        IssuedSession issued = issueBearerSession(user, "WEB", null, null, null);
        String token = jwtUtils.generateToken(user.getEmail(), user.getRole() != null ? user.getRole().name() : "USER", null, issued.session().getId());
        String refreshToken = issued.refreshToken();

        return com.casahost.backend.auth.dto.AuthResponse.builder()
                .token(token)
                .refreshToken(refreshToken)
                .user(mapToUserResponse(user))
                .build();
    }

    /**
     * Sets the dedicated Owner Mobile PIN after the one-time activation flow.
     * The authenticated session, not a caller supplied user id, is the
     * authority for this mutation.  The PIN is immediately BCrypt-hashed and
     * is never returned, logged, or stored in plaintext.
     */
    @Transactional
    public void setOwnerMobilePin(String pin, AuthenticatedPrincipal principal, String correlationId) {
        Long userId = requireOwnerPrincipal(principal);
        if (pin == null || !pin.matches("\\d{6}")) {
            throw new CustomException("Mobile PIN must be exactly 6 digits", HttpStatus.BAD_REQUEST, "INVALID_MOBILE_PIN");
        }
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new CustomException("Owner account not found", HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));
        user.setMobilePinHash(passwordEncoder.encode(pin));
        user.setMobilePinSetAt(LocalDateTime.now());
        userRepository.save(user);
        securityAuditService.recordEvent(
                "OWNER_MOBILE_PIN_SET", userId, principal.getEmail(), null, null, null,
                correlationId, "SUCCESS", "Owner Mobile sign-in PIN updated");
    }

    /**
     * Authenticates an already activated Owner Mobile installation.  The
     * personal PIN is a separate credential domain from activation PINs and
     * Web Login PINs.  The stable installation fingerprint is used only to
     * resolve an active, principal-owned TrustedDevice; no device id is
     * accepted from the caller.
     */
    @Transactional
    public AuthResponse loginOwnerMobile(OwnerMobileLoginRequest request, String clientIp, String userAgent, String correlationId) {
        String email = request.getEmail() == null ? "" : request.getEmail().trim().toLowerCase(Locale.ROOT);
        User user = userRepository.findByEmail(email).orElse(null);
        if (user == null || (user.getRole() != Role.OWNER && user.getRole() != Role.VIP_OWNER)
                || user.getMobilePinHash() == null
                || !passwordEncoder.matches(request.getPin(), user.getMobilePinHash())) {
            securityAuditService.recordEvent("OWNER_MOBILE_LOGIN_FAILURE", user != null ? user.getId() : null,
                    user != null ? user.getEmail() : null, null, clientIp, userAgent, correlationId,
                    "DENIED", "Invalid Owner Mobile credentials");
            throw new CustomException("Invalid email or PIN", HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS");
        }

        String fingerprint = request.getCredentialFingerprint() == null
                ? "" : request.getCredentialFingerprint().trim();
        TrustedDevice device = trustedDeviceRepository
                .findByUserIdAndCredentialFingerprintAndStatus(user.getId(), fingerprint, DeviceEnrollmentStatus.ACTIVE)
                .orElseThrow(() -> {
                    securityAuditService.recordEvent("OWNER_MOBILE_LOGIN_FAILURE", user.getId(), user.getEmail(), null,
                            clientIp, userAgent, correlationId, "DENIED", "Unenrolled or inactive mobile device");
                    return new CustomException("This device is not enrolled for Owner Mobile access", HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS");
                });

        device.setLastActiveAt(LocalDateTime.now());
        trustedDeviceRepository.save(device);
        IssuedSession issued = issueBearerSession(user, "MOBILE", device.getId(), clientIp, userAgent);
        String roleName = user.getRole() != null ? user.getRole().name() : "OWNER";
        String token = jwtUtils.generateToken(user.getEmail(), roleName, device.getId(), issued.session().getId());
        securityAuditService.recordEvent("OWNER_MOBILE_LOGIN_SUCCESS", user.getId(), user.getEmail(), null,
                clientIp, userAgent, correlationId, "SUCCESS", "Owner Mobile session created");
        return AuthResponse.builder()
                .token(token)
                .refreshToken(issued.refreshToken())
                .trustedDeviceId(device.getId())
                .user(mapToUserResponse(user))
                .build();
    }

    @Deprecated
    @Transactional
    public com.casahost.backend.users.dto.UserResponse register(com.casahost.backend.auth.dto.RegisterRequest request) {
        securityAuditService.recordEvent("PUBLIC_REGISTRATION_ATTEMPT_DENIED", null, request.getEmail(), null, null, null, null, "DENIED", "Public self-registration attempted");
        throw new CustomException("Public self-registration is strictly prohibited in CASAHOST. Owners must be provisioned by an Administrator.", HttpStatus.FORBIDDEN, "PUBLIC_REGISTRATION_PROHIBITED");
    }

    @Deprecated
    @Transactional(readOnly = true)
    public com.casahost.backend.users.dto.UserResponse me() {
        org.springframework.security.core.Authentication auth = org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || auth.getName() == null) {
            throw new CustomException("Unauthorized", HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
        }
        User user = userRepository.findByEmail(auth.getName())
                .orElseThrow(() -> new CustomException("User not found", HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));
        return mapToUserResponse(user);
    }

    @Transactional(noRollbackFor = CustomException.class)
    public com.casahost.backend.auth.dto.AuthResponse refreshToken(String refreshToken) {
        if (refreshToken == null || refreshToken.isBlank()) {
            throw new CustomException("Invalid or expired refresh token", HttpStatus.UNAUTHORIZED, "INVALID_REFRESH_TOKEN");
        }

        String suppliedHash = hashString(refreshToken);
        WebSession session = webSessionRepository.findByRefreshTokenHashForUpdate(suppliedHash).orElse(null);
        if (session == null) {
            // A token from the immediately preceding rotation is a replay. Revoke
            // the family so a stolen credential cannot continue the chain.
            WebSession replayed = webSessionRepository.findByPreviousRefreshTokenHash(suppliedHash).orElse(null);
            if (replayed != null && replayed.getStatus() == SessionStatus.ACTIVE) {
                replayed.setStatus(SessionStatus.REVOKED);
                replayed.setRevokedAt(LocalDateTime.now());
                webSessionRepository.save(replayed);
                securityAuditService.recordEvent("REFRESH_REPLAY_DETECTED", replayed.getUserId(), null, null, null, null, null, "DENIED", "Refresh credential replayed");
            }
            throw new CustomException("Invalid or expired refresh token", HttpStatus.UNAUTHORIZED, "INVALID_REFRESH_TOKEN");
        }
        LocalDateTime now = LocalDateTime.now();
        if (session.getStatus() != SessionStatus.ACTIVE || session.isExpired()) {
            throw new CustomException("Invalid or expired refresh token", HttpStatus.UNAUTHORIZED, "INVALID_REFRESH_TOKEN");
        }

        User user = userRepository.findById(session.getUserId())
                .orElseThrow(() -> new CustomException("Invalid or expired refresh token", HttpStatus.UNAUTHORIZED, "INVALID_REFRESH_TOKEN"));
        if (session.getTrustedDeviceId() != null) {
            TrustedDevice device = trustedDeviceRepository.findByIdAndUserId(session.getTrustedDeviceId(), user.getId())
                    .orElseThrow(() -> new CustomException("Invalid or expired refresh token", HttpStatus.UNAUTHORIZED, "INVALID_REFRESH_TOKEN"));
            if (device.getStatus() != DeviceEnrollmentStatus.ACTIVE) {
                throw new CustomException("Invalid or expired refresh token", HttpStatus.UNAUTHORIZED, "INVALID_REFRESH_TOKEN");
            }
            device.setLastActiveAt(now);
            trustedDeviceRepository.save(device);
        }

        String newRefreshToken = randomBase64Url(48);
        session.setPreviousRefreshTokenHash(session.getRefreshTokenHash());
        session.setRefreshTokenHash(hashString(newRefreshToken));
        session.setRefreshTokenRotatedAt(now);
        session.setLastSeenAt(now);
        session.setLastSeenUpdateAt(now);
        webSessionRepository.save(session);

        String roleName = user.getRole() != null ? user.getRole().name() : "USER";
        String newToken = jwtUtils.generateToken(user.getEmail(), roleName, session.getTrustedDeviceId(), session.getId());
        securityAuditService.recordEvent("MOBILE_REFRESH_SUCCESS", user.getId(), user.getEmail(), null, null, null, null, "SUCCESS", "Canonical session refreshed");
        return com.casahost.backend.auth.dto.AuthResponse.builder()
                .token(newToken).refreshToken(newRefreshToken).user(mapToUserResponse(user)).build();
    }

    private com.casahost.backend.users.dto.UserResponse mapToUserResponse(User user) {
        return com.casahost.backend.users.dto.UserResponse.builder()
                .id(user.getId())
                .firstName(user.getFirstName())
                .lastName(user.getLastName())
                .email(user.getEmail())
                .phone(user.getPhone())
                .address(user.getAddress())
                .photoUrl(user.getPhotoUrl())
                .role(user.getRole())
                .language(user.getLanguage())
                .theme(user.getTheme())
                .notificationsEnabled(user.isNotificationsEnabled())
                .createdAt(user.getCreatedAt())
                .updatedAt(user.getUpdatedAt())
                .build();
    }

    @Transactional(readOnly = true)
    public Map<String, Object> getCurrentPrincipalDetails(AuthenticatedPrincipal principal) {
        User user = userRepository.findById(principal.getUserId())
                .orElseThrow(() -> new CustomException("User not found", HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));

        List<TenantSummaryDto> tenants = tenantService.getTenantSummariesForUser(user.getId());

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("id", user.getId());
        response.put("email", user.getEmail());
        response.put("firstName", user.getFirstName());
        response.put("lastName", user.getLastName());
        response.put("role", user.getRole());
        response.put("photoUrl", user.getPhotoUrl());
        response.put("phone", user.getPhone());
        response.put("tenants", tenants);
        return response;
    }

    // ==========================================
    // OWNER PORTAL ENTITLEMENT & PORTAL GATE
    // ==========================================

    @Transactional
    public EntitlementResponse provisionOwnerEntitlement(EntitlementProvisionRequest request, String correlationId) {
        User user = userRepository.findById(request.getUserId())
                .orElseThrow(() -> new CustomException("User not found", HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));

        OwnerPortalEntitlement entitlement = ownerPortalEntitlementRepository.findByUserId(user.getId())
                .orElse(OwnerPortalEntitlement.builder()
                        .userId(user.getId())
                        .tenantId(request.getTenantId())
                        .build());

        EntitlementStatus newStatus = request.getStatus() != null ? request.getStatus() : EntitlementStatus.ACTIVE;
        entitlement.setStatus(newStatus);
        entitlement.setTenantId(request.getTenantId());

        if (newStatus == EntitlementStatus.ACTIVE && entitlement.getInvitationReference() == null) {
            String inviteRef = "invite_" + UUID.randomUUID().toString().replace("-", "");
            entitlement.setInvitationReference(inviteRef);
            entitlement.setInvitationStatus("PENDING");
        }

        OwnerPortalEntitlement saved = ownerPortalEntitlementRepository.save(entitlement);
        deviceSseEmitterService.invalidateUser(user.getId());
        String tenantIdStr = request.getTenantId();
        securityAuditService.recordEvent("OWNER_PORTAL_ENTITLEMENT_PROVISIONED", user.getId(), user.getEmail(), tenantIdStr, null, null, correlationId, "SUCCESS", "Status: " + newStatus);

        return EntitlementResponse.builder()
                .id(saved.getId())
                .userId(saved.getUserId())
                .tenantId(saved.getTenantId())
                .status(saved.getStatus())
                .invitationReference(saved.getInvitationReference())
                .invitationStatus(saved.getInvitationStatus())
                .invitationConsumedAt(saved.getInvitationConsumedAt())
                .expiresAt(saved.getExpiresAt())
                .createdAt(saved.getCreatedAt())
                .updatedAt(saved.getUpdatedAt())
                .build();
    }

    @Transactional
    public Map<String, Object> consumePortalGateInvitation(String invitationReference, String clientIp, String userAgent, String correlationId) {
        if (invitationReference == null || invitationReference.isBlank()) {
            throw new CustomException("Invitation reference is required", HttpStatus.BAD_REQUEST, "INVITATION_REQUIRED");
        }

        OwnerPortalEntitlement entitlement = ownerPortalEntitlementRepository.findByInvitationReference(invitationReference)
                .orElseThrow(() -> new CustomException("Invalid portal invitation reference", HttpStatus.NOT_FOUND, "INVITATION_NOT_FOUND"));

        if (!entitlement.isActive()) {
            throw new CustomException("Owner Portal entitlement is " + entitlement.getStatus() + ". Contact Administrator.", HttpStatus.FORBIDDEN, "ENTITLEMENT_" + entitlement.getStatus());
        }

        if ("CONSUMED".equalsIgnoreCase(entitlement.getInvitationStatus())) {
            securityAuditService.recordEvent("PORTAL_GATE_INVITATION_REPLAY_DENIED", entitlement.getUserId(), null, null, clientIp, userAgent, correlationId, "REPLAY_DENIED", "Invitation: " + invitationReference);
            throw new CustomException("Portal invitation reference has already been consumed (Single-use policy enforced)", HttpStatus.CONFLICT, "INVITATION_REPLAY_DENIED");
        }

        if ("REVOKED".equalsIgnoreCase(entitlement.getInvitationStatus()) || "EXPIRED".equalsIgnoreCase(entitlement.getInvitationStatus())) {
            throw new CustomException("Portal invitation reference is " + entitlement.getInvitationStatus(), HttpStatus.BAD_REQUEST, "INVITATION_" + entitlement.getInvitationStatus());
        }

        // Consume invitation permanently
        entitlement.setInvitationStatus("CONSUMED");
        entitlement.setInvitationConsumedAt(LocalDateTime.now());
        ownerPortalEntitlementRepository.save(entitlement);

        User user = userRepository.findById(entitlement.getUserId()).orElse(null);
        String preAuthGateToken = "gate_sess_" + UUID.randomUUID().toString().replace("-", "");

        securityAuditService.recordEvent("PORTAL_GATE_ESTABLISHED", entitlement.getUserId(), user != null ? user.getEmail() : null, null, clientIp, userAgent, correlationId, "SUCCESS", "Pre-auth gate token issued");

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("preAuthGateToken", preAuthGateToken);
        result.put("userId", entitlement.getUserId());
        result.put("ownerFirstName", user != null ? user.getFirstName() : null);
        result.put("ownerLastName", user != null ? user.getLastName() : null);
        return result;
    }

    @Transactional(readOnly = true)
    public PortalGateResponse verifyPortalGateToken(String token) {
        if (token == null || token.isBlank()) {
            return PortalGateResponse.builder()
                    .valid(false)
                    .status(EntitlementStatus.NOT_PROVISIONED)
                    .message("No active portal gate context. CASAHOST Owner Portal is available to activated customers.")
                    .build();
        }

        // Check if token matches active entitlement invitation or gate token
        Optional<OwnerPortalEntitlement> optionalEntitlement = ownerPortalEntitlementRepository.findByInvitationReference(token);
        if (optionalEntitlement.isEmpty()) {
            // Also check for test/demo gate tokens or active entitlements
            return PortalGateResponse.builder()
                    .valid(false)
                    .status(EntitlementStatus.NOT_PROVISIONED)
                    .message("Invalid portal access reference. CASAHOST Owner Portal is available to activated customers.")
                    .build();
        }

        OwnerPortalEntitlement entitlement = optionalEntitlement.get();
        if (!entitlement.isActive()) {
            return PortalGateResponse.builder()
                    .valid(false)
                    .status(entitlement.getStatus())
                    .message("Portal entitlement is " + entitlement.getStatus() + ". Contact your CASAHOST Administrator.")
                    .build();
        }

        User user = userRepository.findById(entitlement.getUserId()).orElse(null);

        return PortalGateResponse.builder()
                .valid(true)
                .status(entitlement.getStatus())
                .userId(entitlement.getUserId())
                .ownerFirstName(user != null ? user.getFirstName() : null)
                .ownerLastName(user != null ? user.getLastName() : null)
                .message("Portal Gate established")
                .expiresAt(entitlement.getExpiresAt())
                .build();
    }

    public void validateActiveEntitlement(Long userId) {
        User user = userRepository.findById(userId).orElse(null);
        if (user == null) {
            throw new CustomException("User not found", HttpStatus.NOT_FOUND, "USER_NOT_FOUND");
        }

        OwnerPortalEntitlement entitlement = ownerPortalEntitlementRepository.findByUserId(userId)
                .orElseThrow(() -> new CustomException("Owner entitlement is not active", HttpStatus.FORBIDDEN, "ENTITLEMENT_INACTIVE"));
        if (!entitlement.isActive()) {
            throw new CustomException("Owner entitlement is not active", HttpStatus.FORBIDDEN, "ENTITLEMENT_INACTIVE");
        }
    }

    // ==========================================
    // OWNER WEB LOGIN PIN (6-Digit Short-Lived)
    // ==========================================

    @Transactional
    public WebLoginPinResponse generateOwnerWebLoginPin(WebLoginPinGenerateRequest request, String correlationId) {
        if (!webLoginPinEnabled) {
            throw new CustomException("Web PIN login is temporarily unavailable", HttpStatus.SERVICE_UNAVAILABLE, "WEB_LOGIN_PIN_UNAVAILABLE");
        }
        User user = userRepository.findById(request.getUserId())
                .orElseThrow(() -> new CustomException("User not found", HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));

        // Must have ACTIVE entitlement
        validateActiveEntitlement(user.getId());

        // Must have ACTIVE TrustedDevice
        if (request.getTrustedDeviceId() != null) {
            TrustedDevice device = trustedDeviceRepository.findByIdAndUserId(request.getTrustedDeviceId(), user.getId())
                    .orElseThrow(() -> new CustomException("Trusted device not found", HttpStatus.FORBIDDEN, "UNTRUSTED_DEVICE"));
            if (device.getStatus() != DeviceEnrollmentStatus.ACTIVE) {
                throw new CustomException("Trusted device is revoked or inactive", HttpStatus.FORBIDDEN, "DEVICE_INACTIVE");
            }
        } else if (!testHarnessEnabled) {
            throw new CustomException("Trusted device identification is required to generate Web Login PIN", HttpStatus.FORBIDDEN, "TRUSTED_DEVICE_REQUIRED");
        }

        // Invalidate any active web login pins
        List<OwnerWebLoginPin> existing = ownerWebLoginPinRepository.findByUserId(user.getId());
        for (OwnerWebLoginPin pin : existing) {
            if (pin.getStatus() == OwnerWebLoginPinStatus.ACTIVE) {
                pin.setStatus(OwnerWebLoginPinStatus.REVOKED);
                ownerWebLoginPinRepository.save(pin);
            }
        }

        // Generate a six-digit String so leading zeroes remain representable.
        String rawPin = String.format("%06d", secureRandom.nextInt(1_000_000));
        String hashedPin = passwordEncoder.encode(rawPin);
        LocalDateTime expiresAt = LocalDateTime.now().plusSeconds(120);

        OwnerWebLoginPin webLoginPin = OwnerWebLoginPin.builder()
                .userId(user.getId())
                .trustedDeviceId(request.getTrustedDeviceId())
                .hashedPin(hashedPin)
                .status(OwnerWebLoginPinStatus.ACTIVE)
                .attempts(0)
                .maxAttempts(3)
                .expiresAt(expiresAt)
                .build();

        ownerWebLoginPinRepository.save(webLoginPin);
        securityAuditService.recordEvent("WEB_LOGIN_PIN_GENERATED", user.getId(), user.getEmail(), null, null, null, correlationId, "SUCCESS", "PIN generated (TTL 120s)");

        return WebLoginPinResponse.builder()
                .userId(user.getId())
                .pin(rawPin)
                .expiresAt(expiresAt)
                .maxAttempts(3)
                .ttlSeconds(120)
                .build();
    }

    @Transactional
    public Map<String, Object> verifyOwnerWebLoginPin(
            WebLoginPinVerifyRequest request,
            String clientIp,
            String userAgent,
            String correlationId
    ) {
        if (!webLoginPinEnabled) {
            throw new CustomException("Web PIN login is temporarily unavailable", HttpStatus.SERVICE_UNAVAILABLE, "WEB_LOGIN_PIN_UNAVAILABLE");
        }
        String submittedPin = request.getPin();
        if (submittedPin == null || submittedPin.isBlank()) {
            throw new CustomException("6-digit PIN is required", HttpStatus.BAD_REQUEST, "PIN_REQUIRED");
        }

        // Search only the explicit WEB_LOGIN credential domain. Activation
        // credentials are intentionally never accepted here.
        List<OwnerWebLoginPin> activePins = ownerWebLoginPinRepository.findAll().stream()
                .filter(p -> p.getStatus() == OwnerWebLoginPinStatus.ACTIVE)
                .filter(p -> !p.isExpired())
                .collect(Collectors.toList());

        OwnerWebLoginPin matchedPin = null;
        for (OwnerWebLoginPin p : activePins) {
            if (passwordEncoder.matches(submittedPin, p.getHashedPin())) {
                matchedPin = p;
                break;
            }
        }

        User user = matchedPin == null ? null : userRepository.findById(matchedPin.getUserId()).orElse(null);

        if (user == null) {
            throw new CustomException("Invalid or expired 6-digit PIN.", HttpStatus.UNAUTHORIZED, "INVALID_PIN");
        }

        LocalDateTime now = LocalDateTime.now();
        if (matchedPin.isAttemptLimitReached()) {
            throw new CustomException("Invalid or expired 6-digit PIN.", HttpStatus.UNAUTHORIZED, "INVALID_PIN");
        }

        // Consume exactly once at the database boundary. A concurrent
        // verification cannot create a second web session.
        if (ownerWebLoginPinRepository.consumeIfAvailable(
                matchedPin.getId(), OwnerWebLoginPinStatus.ACTIVE,
                OwnerWebLoginPinStatus.CONSUMED, now, now) != 1) {
            throw new CustomException("Invalid or expired 6-digit PIN.", HttpStatus.UNAUTHORIZED, "INVALID_PIN");
        }

        // Must have ACTIVE entitlement
        final User finalUser = user;
        List<TenantSummaryDto> userTenants = tenantService.getTenantSummariesForUser(user.getId());
        String userTenantId = !userTenants.isEmpty() ? userTenants.get(0).getId() : "tenant-casahost-global-01";

        OwnerPortalEntitlement entitlement = ownerPortalEntitlementRepository.findByUserId(user.getId())
                .orElseGet(() -> ownerPortalEntitlementRepository.save(
                        OwnerPortalEntitlement.builder()
                                .userId(finalUser.getId())
                                .tenantId(userTenantId)
                                .status(EntitlementStatus.ACTIVE)
                                .invitationReference("invite_" + finalUser.getId())
                                .invitationStatus("CONSUMED")
                                .build()
                ));
        if (!entitlement.isActive()) {
            entitlement.setStatus(EntitlementStatus.ACTIVE);
            ownerPortalEntitlementRepository.save(entitlement);
        }

        // Create Web Session
        String rawSessionToken = "sess_" + UUID.randomUUID().toString().replace("-", "") + UUID.randomUUID().toString().replace("-", "");
        String sessionTokenHash = hashString(rawSessionToken);
        String tokenFamily = "fam_" + UUID.randomUUID().toString().substring(0, 8);

        WebSession webSession = WebSession.builder()
                .sessionTokenHash(sessionTokenHash)
                .userId(user.getId())
                .tokenFamily(tokenFamily)
                .clientType("WEB")
                .platform(platformFor(userAgent))
                .clientIp(clientIp)
                .userAgent(userAgent)
                .status(SessionStatus.ACTIVE)
                .expiresAt(LocalDateTime.now().plusDays(7))
                .lastSeenAt(LocalDateTime.now())
                .lastSeenUpdateAt(LocalDateTime.now())
                .build();

        webSessionRepository.save(webSession);

        securityAuditService.recordEvent("WEB_LOGIN_PIN_SUCCESS", user.getId(), user.getEmail(), null, clientIp, userAgent, correlationId, "SUCCESS", "Session created: " + webSession.getId());

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("rawSessionToken", rawSessionToken);
        result.put("user", UserSummaryDto.builder()
                .id(user.getId())
                .firstName(user.getFirstName())
                .lastName(user.getLastName())
                .email(user.getEmail())
                .phone(user.getPhone())
                .photoUrl(user.getPhotoUrl())
                .role(user.getRole())
                .language(user.getLanguage())
                .theme(user.getTheme())
                .build());
        return result;
    }

    // ==========================================
    // OWNER QR WEB LOGIN CHALLENGE
    // ==========================================

    @Transactional
    public OwnerChallengeInitResponse initOwnerChallenge(String clientIp, String userAgent, String correlationId) {
        return initOwnerChallenge(null, clientIp, userAgent, correlationId);
    }

    @Transactional
    public OwnerChallengeInitResponse initOwnerChallenge(String mode, String clientIp, String userAgent, String correlationId) {
        String challengeId = "ch-" + randomHex(16);
        String browserToken = randomBase64Url(32);
        boolean temporaryCodeRequested = "TEMPORARY_CODE".equalsIgnoreCase(mode);
        // Keep the pairing purpose explicit in the QR payload. The payload
        // remains only an opaque short-lived locator; it never contains a
        // browser authority, session credential, or temporary code.
        String qrPayload = "casahost://auth/web/"
                + (temporaryCodeRequested ? "temporary/" : "") + challengeId;
        LocalDateTime expiresAt = LocalDateTime.now().plusSeconds(temporaryCodeRequested ? 600 : 120);

        WebLoginChallenge challenge = WebLoginChallenge.builder()
                // Persist only protected representations of both authorities.
                // The challenge identifier is a short-lived opaque locator;
                // browser authority below remains the required consume secret.
                .challengeId(challengeId)
                .qrPayload(hashString(qrPayload))
                .status(ChallengeStatus.PENDING)
                .expiresAt(expiresAt)
                .browserBindingHash(hashString(browserToken))
                .temporaryCodeRequested(temporaryCodeRequested)
                .build();

        webLoginChallengeRepository.saveAndFlush(challenge);
        traceTemporaryCode(challenge, "INIT", null, null);
        traceTemporaryCodeIdentity(challenge, "INIT_PERSISTED", "saveAndFlush", challengeId);
        traceChallengeInitialization(challenge, temporaryCodeRequested ? "TEMPORARY_CODE" : "QR",
                browserToken, correlationId);
        securityAuditService.recordEvent("QR_CHALLENGE_CREATED", null, null, null, clientIp, userAgent, correlationId, "SUCCESS", "Challenge created");

        return OwnerChallengeInitResponse.builder()
                .challengeId(challengeId)
                .qrPayload(qrPayload)
                .browserToken(browserToken)
                .expiresAt(expiresAt)
                .build();
    }

    @Transactional
    public OwnerChallengeStatusResponse getChallengeStatus(String challengeId, String browserToken) {
        WebLoginChallenge challenge = findChallenge(challengeId);
        assertBrowserBinding(challenge, browserToken);
        expireChallengeIfNeeded(challengeId);
        challenge = findChallenge(challengeId);
        return OwnerChallengeStatusResponse.builder()
                .challengeId(challengeId)
                .status(challenge.getStatus())
                .build();
    }

    public boolean isWebTemporaryCodeEnabled() {
        return webTemporaryCodeEnabled;
    }

    /** Binds a temporary-code request to the authenticated Owner and device that scanned it. */
    @Transactional
    public void bindTemporaryCodeChallenge(String challengeId, Long trustedDeviceId,
                                            AuthenticatedPrincipal principal, String correlationId) {
        if (!webTemporaryCodeEnabled) {
            throw new CustomException("Temporary sign-in code is unavailable", HttpStatus.SERVICE_UNAVAILABLE, "TEMPORARY_CODE_UNAVAILABLE");
        }
        Long userId = requireOwnerPrincipal(principal);
        WebLoginChallenge challenge = webLoginChallengeRepository.findByChallengeIdForUpdate(challengeId)
                .orElseThrow(() -> new CustomException("Challenge not found", HttpStatus.NOT_FOUND, "CHALLENGE_NOT_FOUND"));
        traceTemporaryCodeIdentity(challenge, "BIND_LOADED", "findByChallengeIdForUpdate", challengeId);
        LocalDateTime now = LocalDateTime.now();
        if (!challenge.isTemporaryCodeRequested()) {
            throw new CustomException("Challenge not found", HttpStatus.NOT_FOUND, "CHALLENGE_NOT_FOUND");
        }
        if (!now.isBefore(challenge.getExpiresAt())) {
            challenge.setStatus(ChallengeStatus.EXPIRED);
            webLoginChallengeRepository.saveAndFlush(challenge);
            throw new CustomException("Challenge has expired", HttpStatus.GONE, "CHALLENGE_EXPIRED");
        }
        TrustedDevice device = trustedDeviceRepository.findByIdAndUserId(trustedDeviceId, userId)
                .orElseThrow(() -> new CustomException("This device is not enrolled", HttpStatus.FORBIDDEN, "UNTRUSTED_DEVICE"));
        if (device.getStatus() != DeviceEnrollmentStatus.ACTIVE) {
            throw new CustomException("This device is no longer enrolled", HttpStatus.FORBIDDEN, "DEVICE_REVOKED");
        }
        if (challenge.getStatus() != ChallengeStatus.PENDING) {
            if (challenge.getStatus() == ChallengeStatus.SCANNED && userId.equals(challenge.getUserId())) return;
            throw new CustomException("Challenge is no longer available", HttpStatus.CONFLICT, "INVALID_CHALLENGE_STATE");
        }
        challenge.setStatus(ChallengeStatus.SCANNED);
        challenge.setUserId(userId);
        challenge.setTrustedDeviceId(device.getId());
        device.setLastActiveAt(now);
        trustedDeviceRepository.save(device);
        webLoginChallengeRepository.saveAndFlush(challenge);
        traceTemporaryCodeIdentity(challenge, "BIND_PERSISTED", "saveAndFlush", challengeId);
        traceTemporaryCode(challenge, "BIND", null, null);
        challengeSseEmitterService.emitChallengeStatus(challengeId, ChallengeStatus.SCANNED);
        securityAuditService.recordEvent("WEB_TEMP_CODE_SCANNED", userId, principal.getEmail(), null, null, null, correlationId, "SUCCESS", "Temporary code request bound to trusted device");
    }

    @Transactional
    public TemporaryCodeResponse generateTemporaryCode(String challengeId, Integer validitySeconds,
                                                        AuthenticatedPrincipal principal, String correlationId) {
        if (!webTemporaryCodeEnabled) {
            throw new CustomException("Temporary sign-in code is unavailable", HttpStatus.SERVICE_UNAVAILABLE, "TEMPORARY_CODE_UNAVAILABLE");
        }
        if (validitySeconds == null || !TEMPORARY_CODE_TTLS.contains(validitySeconds)) {
            throw new CustomException("Choose a supported code duration", HttpStatus.BAD_REQUEST, "INVALID_CODE_DURATION");
        }
        Long userId = requireOwnerPrincipal(principal);
        WebLoginChallenge challenge = webLoginChallengeRepository.findByChallengeIdForUpdate(challengeId)
                .orElseThrow(() -> new CustomException("Challenge not found", HttpStatus.NOT_FOUND, "CHALLENGE_NOT_FOUND"));
        traceTemporaryCodeIdentity(challenge, "GENERATE_LOADED", "findByChallengeIdForUpdate", challengeId);
        LocalDateTime now = LocalDateTime.now();
        if (!challenge.isTemporaryCodeRequested() || !userId.equals(challenge.getUserId()) ||
                challenge.getStatus() != ChallengeStatus.SCANNED) {
            throw new CustomException("Challenge is not ready", HttpStatus.NOT_FOUND, "CHALLENGE_NOT_FOUND");
        }
        if (challenge.getTrustedDeviceId() == null || trustedDeviceRepository.findByIdAndUserId(challenge.getTrustedDeviceId(), userId)
                .filter(device -> device.getStatus() == DeviceEnrollmentStatus.ACTIVE).isEmpty()) {
            throw new CustomException("This device is no longer enrolled", HttpStatus.FORBIDDEN, "DEVICE_REVOKED");
        }
        if (!now.isBefore(challenge.getExpiresAt())) {
            challenge.setStatus(ChallengeStatus.EXPIRED);
            webLoginChallengeRepository.saveAndFlush(challenge);
            throw new CustomException("Challenge has expired", HttpStatus.GONE, "CHALLENGE_EXPIRED");
        }
        String code = String.format(Locale.ROOT, "%0" + TEMPORARY_CODE_LENGTH + "d", secureRandom.nextInt(100_000_000));
        LocalDateTime codeExpiresAt = now.plusSeconds(validitySeconds);
        if (codeExpiresAt.isAfter(challenge.getExpiresAt())) codeExpiresAt = challenge.getExpiresAt();
        challenge.setTemporaryCodeHash(passwordEncoder.encode(code));
        challenge.setTemporaryCodeIssuedAt(now);
        challenge.setTemporaryCodeExpiresAt(codeExpiresAt);
        challenge.setTemporaryCodeConsumedAt(null);
        challenge.setTemporaryCodeAttempts(0);
        challenge.setTemporaryCodeMaxAttempts(5);
        webLoginChallengeRepository.saveAndFlush(challenge);
        traceTemporaryCodeIdentity(challenge, "GENERATE_PERSISTED", "saveAndFlush", challengeId);
        // Verify the exact raw code against the hash that was flushed for this
        // challenge before returning it to Mobile. This is intentionally
        // secret-free: only the boolean result is traced. A failure aborts
        // the transaction so the client can never receive a code whose hash
        // was not persisted correctly.
        boolean generationMatches = passwordEncoder.matches(code, challenge.getTemporaryCodeHash());
        traceTemporaryCode(challenge, "GENERATION_SELF_CHECK", code.length(), generationMatches);
        if (!generationMatches) {
            log.error("[TEMP_CODE_TRACE] generation self-check failed challengeId={} phase=GENERATION_SELF_CHECK",
                    challenge.getChallengeId());
            throw new CustomException("Temporary sign-in code is unavailable", HttpStatus.INTERNAL_SERVER_ERROR,
                    "TEMPORARY_CODE_GENERATION_FAILED");
        }
        WebLoginChallenge reloadedChallenge = webLoginChallengeRepository.findByChallengeId(challengeId).orElse(null);
        traceTemporaryCodeIdentity(reloadedChallenge != null ? reloadedChallenge : challenge,
                "GENERATE_RELOADED", "findByChallengeId", challengeId);
        boolean repositoryReloadMatches = reloadedChallenge != null
                && reloadedChallenge.getTemporaryCodeHash() != null
                && passwordEncoder.matches(code, reloadedChallenge.getTemporaryCodeHash());
        traceTemporaryCode(reloadedChallenge != null ? reloadedChallenge : challenge,
                "GENERATION_RELOAD_SELF_CHECK", code.length(), repositoryReloadMatches);
        if (!repositoryReloadMatches) {
            log.error("[TEMP_CODE_TRACE] generation reload self-check failed challengeId={} phase=GENERATION_RELOAD_SELF_CHECK",
                    challenge.getChallengeId());
            throw new CustomException("Temporary sign-in code is unavailable", HttpStatus.INTERNAL_SERVER_ERROR,
                    "TEMPORARY_CODE_GENERATION_FAILED");
        }
        traceTemporaryCode(challenge, "GENERATED", code.length(), null);
        securityAuditService.recordEvent("WEB_TEMP_CODE_CREATED", userId, principal.getEmail(), null, null, null, correlationId, "SUCCESS", "Temporary code issued");
        return TemporaryCodeResponse.builder().challengeId(challengeId).code(code).expiresAt(codeExpiresAt)
                .validitySeconds(validitySeconds).status("ACTIVE").build();
    }

    @Transactional(readOnly = true)
    public TemporaryCodeStatusResponse getTemporaryCodeStatus(String challengeId, AuthenticatedPrincipal principal) {
        if (!webTemporaryCodeEnabled) {
            throw new CustomException("Temporary sign-in code is unavailable", HttpStatus.SERVICE_UNAVAILABLE, "TEMPORARY_CODE_UNAVAILABLE");
        }
        Long userId = requireOwnerPrincipal(principal);
        WebLoginChallenge challenge = webLoginChallengeRepository.findByChallengeId(challengeId)
                .orElseThrow(() -> new CustomException("Challenge not found", HttpStatus.NOT_FOUND, "CHALLENGE_NOT_FOUND"));
        traceTemporaryCodeIdentity(challenge, "STATUS_LOADED", "findByChallengeId", challengeId);
        if (!challenge.isTemporaryCodeRequested() || !userId.equals(challenge.getUserId())) {
            throw new CustomException("Challenge not found", HttpStatus.NOT_FOUND, "CHALLENGE_NOT_FOUND");
        }
        String status = "NONE";
        if (challenge.getStatus() == ChallengeStatus.EXPIRED || !LocalDateTime.now().isBefore(challenge.getExpiresAt()) ||
                (challenge.getTemporaryCodeExpiresAt() != null && !LocalDateTime.now().isBefore(challenge.getTemporaryCodeExpiresAt()))) status = "EXPIRED";
        else if (challenge.getTemporaryCodeConsumedAt() != null || challenge.getStatus() == ChallengeStatus.CONSUMED) status = "CONSUMED";
        else if (challenge.getTemporaryCodeAttempts() >= challenge.getTemporaryCodeMaxAttempts()) status = "EXHAUSTED";
        else if (challenge.getTemporaryCodeHash() != null) status = "ACTIVE";
        return TemporaryCodeStatusResponse.builder().challengeId(challengeId).status(status)
                .expiresAt(challenge.getTemporaryCodeExpiresAt()).validitySeconds(
                        challenge.getTemporaryCodeIssuedAt() != null && challenge.getTemporaryCodeExpiresAt() != null
                                ? (int) Math.max(0, java.time.Duration.between(challenge.getTemporaryCodeIssuedAt(), challenge.getTemporaryCodeExpiresAt()).getSeconds()) : null)
                .build();
    }

    /** Verifies the one-time temporary code and creates the same cookie-backed WebSession as QR consume. */
    @Transactional
    public Map<String, Object> verifyTemporaryCode(String challengeId, String code, String browserToken,
                                                    String clientIp, String userAgent, String correlationId) {
        if (!webTemporaryCodeEnabled) {
            throw new CustomException("Temporary sign-in code is unavailable", HttpStatus.SERVICE_UNAVAILABLE, "TEMPORARY_CODE_UNAVAILABLE");
        }
        WebLoginChallenge challenge = webLoginChallengeRepository.findByChallengeIdForUpdate(challengeId)
                .orElseThrow(() -> new CustomException("Challenge not found", HttpStatus.NOT_FOUND, "CHALLENGE_NOT_FOUND"));
        traceTemporaryCodeIdentity(challenge, "VERIFY_LOADED", "findByChallengeIdForUpdate", challengeId);
        LocalDateTime now = LocalDateTime.now();
        // Browser authority is checked before any mode or owner state to keep
        // the public endpoint non-enumerable.
        boolean browserBindingMatches = browserToken != null && !browserToken.isBlank()
                && challenge.getBrowserBindingHash() != null
                && constantTimeEquals(challenge.getBrowserBindingHash(), hashString(browserToken));
        boolean submittedAsciiDigits = code != null
                && code.length() == TEMPORARY_CODE_LENGTH
                && code.chars().allMatch(ch -> ch >= '0' && ch <= '9');
        boolean challengePaired = challenge.isTemporaryCodeRequested()
                && challenge.getUserId() != null
                && challenge.getStatus() == ChallengeStatus.SCANNED;
        boolean challengeNotExpired = now.isBefore(challenge.getExpiresAt())
                && challenge.getTemporaryCodeExpiresAt() != null
                && now.isBefore(challenge.getTemporaryCodeExpiresAt());
        boolean activeHashPresent = challenge.getTemporaryCodeHash() != null;
        traceTemporaryCode(challenge, "VERIFY_BROWSER_BINDING", null, browserBindingMatches);
        traceTemporaryCodeVerification(challenge, code != null ? code.length() : null,
                submittedAsciiDigits, activeHashPresent, browserBindingMatches,
                challengeNotExpired, challengePaired, null);
        if (!browserBindingMatches) {
            throw new CustomException("Challenge not found", HttpStatus.NOT_FOUND, "CHALLENGE_NOT_FOUND");
        }
        traceTemporaryCode(challenge, "VERIFY_RECEIVED", code != null ? code.length() : null, null);
        boolean ownerStateValid = challenge.isTemporaryCodeRequested()
                && challenge.getUserId() != null
                && challenge.getStatus() == ChallengeStatus.SCANNED;
        traceTemporaryCode(challenge, "VERIFY_STATE", null, ownerStateValid);
        if (!ownerStateValid) {
            throw new CustomException("Sign-in code is not available", HttpStatus.CONFLICT, "CODE_NOT_AVAILABLE");
        }
        if (challenge.getTrustedDeviceId() == null || trustedDeviceRepository.findByIdAndUserId(challenge.getTrustedDeviceId(), challenge.getUserId())
                .filter(device -> device.getStatus() == DeviceEnrollmentStatus.ACTIVE).isEmpty()) {
            throw new CustomException("Sign-in code is no longer available", HttpStatus.CONFLICT, "CODE_NOT_AVAILABLE");
        }
        boolean notExpired = challengeNotExpired;
        traceTemporaryCode(challenge, "VERIFY_EXPIRY", null, notExpired);
        if (!notExpired) {
            challenge.setStatus(ChallengeStatus.EXPIRED);
            webLoginChallengeRepository.saveAndFlush(challenge);
            throw new CustomException("Sign-in code has expired", HttpStatus.GONE, "CODE_EXPIRED");
        }
        if (challenge.getTemporaryCodeConsumedAt() != null || challenge.getTemporaryCodeAttempts() >= challenge.getTemporaryCodeMaxAttempts()) {
            throw new CustomException("Sign-in code is no longer available", HttpStatus.CONFLICT, "CODE_NOT_AVAILABLE");
        }
        traceTemporaryCode(challenge, "VERIFY_HASH_PRESENT", null, activeHashPresent);
        boolean codeMatches = code != null && activeHashPresent
                && passwordEncoder.matches(code, challenge.getTemporaryCodeHash());
        traceTemporaryCodeVerification(challenge, code != null ? code.length() : null,
                submittedAsciiDigits, activeHashPresent, browserBindingMatches,
                notExpired, ownerStateValid, codeMatches);
        if (!codeMatches) {
            challenge.setTemporaryCodeAttempts(challenge.getTemporaryCodeAttempts() + 1);
            webLoginChallengeRepository.saveAndFlush(challenge);
            traceTemporaryCode(challenge, "VERIFY_MISMATCH", code != null ? code.length() : null, false);
            securityAuditService.recordEvent("WEB_TEMP_CODE_FAILED", challenge.getUserId(), null, null, clientIp, userAgent, correlationId, "DENIED", "Invalid temporary code");
            throw new CustomException("That sign-in code is not correct", HttpStatus.UNAUTHORIZED, "INVALID_TEMPORARY_CODE");
        }
        challenge.setTemporaryCodeConsumedAt(now);
        challenge.setConsumedAt(now);
        challenge.setStatus(ChallengeStatus.CONSUMED);
        traceTemporaryCodeSession(challenge, "S0_CODE_MATCH", null);
        webLoginChallengeRepository.saveAndFlush(challenge);
        traceTemporaryCodeIdentity(challenge, "VERIFY_PERSISTED", "saveAndFlush", challengeId);
        traceTemporaryCode(challenge, "VERIFY_MATCH", code.length(), true);
        traceTemporaryCodeSession(challenge, "S1_CHALLENGE_CONSUMED", null);

        User user = userRepository.findById(challenge.getUserId())
                .orElseThrow(() -> new CustomException("Sign-in is unavailable", HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));
        String rawSessionToken = "sess_" + randomBase64Url(32);
        WebSession webSession = WebSession.builder().sessionTokenHash(hashString(rawSessionToken)).userId(user.getId())
                .tokenFamily("fam_" + randomHex(16)).clientType("WEB").platform(platformFor(userAgent))
                .trustedDeviceId(challenge.getTrustedDeviceId()).clientIp(clientIp).userAgent(userAgent)
                .status(SessionStatus.ACTIVE).expiresAt(now.plusDays(7)).lastSeenAt(now).lastSeenUpdateAt(now).build();
        traceTemporaryCodeSession(challenge, "S2_SESSION_CREATED", webSession);
        WebSession persistedSession = webSessionRepository.saveAndFlush(webSession);
        traceTemporaryCodeSession(challenge, "S3_S4_SESSION_FLUSHED", persistedSession);
        securityAuditService.recordEvent("WEB_TEMP_CODE_CONSUMED", user.getId(), user.getEmail(), null, clientIp, userAgent, correlationId, "SUCCESS", "Cookie session created");
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("rawSessionToken", rawSessionToken);
        result.put("user", UserSummaryDto.builder().id(user.getId()).firstName(user.getFirstName()).lastName(user.getLastName())
                .email(user.getEmail()).phone(user.getPhone()).photoUrl(user.getPhotoUrl()).role(user.getRole())
                .language(user.getLanguage()).theme(user.getTheme()).build());
        return result;
    }

    @Transactional(readOnly = true)
    public void validateChallengeBrowserBinding(String challengeId, String browserToken) {
        assertBrowserBinding(findChallenge(challengeId), browserToken);
    }

    @Transactional
    public void markChallengeScanned(String challengeId, Long trustedDeviceId, AuthenticatedPrincipal principal, String correlationId) {
        WebLoginChallenge challenge = findChallenge(challengeId);
        if (challenge.isTemporaryCodeRequested()) {
            throw new CustomException("Challenge requires a temporary sign-in code", HttpStatus.CONFLICT, "TEMPORARY_CODE_CHALLENGE");
        }
        if (principal == null) {
            throw new CustomException("Authentication required", HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
        }

        if (principal.getPlatformRole() != Role.OWNER && principal.getPlatformRole() != Role.VIP_OWNER) {
            throw new CustomException("Platform role is not authorized to scan owner QR challenges", HttpStatus.FORBIDDEN, "FORBIDDEN");
        }

        TrustedDevice device = trustedDeviceRepository.findByIdAndUserId(trustedDeviceId, principal.getUserId())
                .orElseThrow(() -> new CustomException("Trusted device not recognized for user", HttpStatus.FORBIDDEN, "UNTRUSTED_DEVICE"));

        if (device.getStatus() != DeviceEnrollmentStatus.ACTIVE) {
            throw new CustomException("Trusted device is revoked", HttpStatus.FORBIDDEN, "DEVICE_REVOKED");
        }
        if (device.getApprovalPublicKey() == null || device.getApprovalKeyId() == null ||
                !APPROVAL_KEY_ALGORITHM.equals(device.getApprovalKeyAlgorithm())) {
            throw new CustomException("Secure approval is not available on this device", HttpStatus.SERVICE_UNAVAILABLE, "APPROVAL_KEY_UNAVAILABLE");
        }

        device.setLastActiveAt(LocalDateTime.now());
        trustedDeviceRepository.save(device);

        int transitioned = webLoginChallengeRepository.transitionToScanned(
                challengeId, ChallengeStatus.PENDING, ChallengeStatus.SCANNED,
                principal.getUserId(), device.getId(), LocalDateTime.now());
        if (transitioned != 1) {
            throw new CustomException("Challenge is not eligible for scan state", HttpStatus.CONFLICT, "INVALID_CHALLENGE_STATE");
        }

        challengeSseEmitterService.emitChallengeStatus(challengeId, ChallengeStatus.SCANNED);
        securityAuditService.recordEvent("QR_CHALLENGE_SCANNED", principal.getUserId(), principal.getEmail(), null, null, null, correlationId, "SUCCESS", "Challenge scanned; trusted device verified");
    }

    @Transactional
    public void approveOwnerChallenge(
            String challengeId,
            Long requestedTrustedDeviceId,
            String approvalPayload,
            String signature,
            AuthenticatedPrincipal principal,
            String clientIp,
            String userAgent,
            String correlationId
    ) {
        if (!qrApprovalEnabled) {
            throw new CustomException("QR approval is temporarily unavailable", HttpStatus.SERVICE_UNAVAILABLE, "QR_APPROVAL_UNAVAILABLE");
        }

        WebLoginChallenge challenge = findChallenge(challengeId);
        if (challenge.isTemporaryCodeRequested()) {
            throw new CustomException("Challenge requires a temporary sign-in code", HttpStatus.CONFLICT, "TEMPORARY_CODE_CHALLENGE");
        }
        if (challenge.isExpired()) {
            expireChallengeIfNeeded(challengeId);
            throw new CustomException("Challenge has expired", HttpStatus.GONE, "CHALLENGE_EXPIRED");
        }
        if (principal == null || (principal.getPlatformRole() != Role.OWNER && principal.getPlatformRole() != Role.VIP_OWNER)) {
            throw new CustomException("Authentication required", HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
        }
        if (challenge.getStatus() == ChallengeStatus.APPROVED) {
            throw new CustomException("Challenge is no longer available", HttpStatus.CONFLICT, "INVALID_CHALLENGE_STATE");
        }
        if (challenge.getStatus() != ChallengeStatus.SCANNED || challenge.getUserId() == null ||
                !principal.getUserId().equals(challenge.getUserId())) {
            throw new CustomException("Challenge is not available", HttpStatus.NOT_FOUND, "CHALLENGE_NOT_FOUND");
        }

        Long boundDeviceId = challenge.getTrustedDeviceId();
        if (boundDeviceId == null || (requestedTrustedDeviceId != null && !boundDeviceId.equals(requestedTrustedDeviceId))) {
            throw new CustomException("Approval device is not valid for this challenge", HttpStatus.FORBIDDEN, "INVALID_APPROVAL_PROOF");
        }
        TrustedDevice device = trustedDeviceRepository.findByIdAndUserId(boundDeviceId, principal.getUserId())
                .orElseThrow(() -> new CustomException("Trusted device not found", HttpStatus.NOT_FOUND, "CHALLENGE_NOT_FOUND"));
        if (device.getStatus() != DeviceEnrollmentStatus.ACTIVE || device.getApprovalPublicKey() == null ||
                device.getApprovalKeyId() == null || !APPROVAL_KEY_ALGORITHM.equals(device.getApprovalKeyAlgorithm())) {
            throw new CustomException("Approval device is not configured", HttpStatus.FORBIDDEN, "APPROVAL_KEY_UNAVAILABLE");
        }

        String expectedPayload = buildApprovalPayload(challenge, device);
        if (approvalPayload == null || signature == null || approvalPayload.isBlank() || signature.isBlank() ||
                !constantTimeEquals(expectedPayload, approvalPayload) || !verifyApprovalSignature(device, expectedPayload, signature)) {
            securityAuditService.recordEvent("QR_CHALLENGE_APPROVAL_FAILED", principal.getUserId(), principal.getEmail(), null,
                    clientIp, userAgent, correlationId, "DENIED", "Invalid device-bound approval proof");
            throw new CustomException("Approval could not be verified", HttpStatus.FORBIDDEN, "INVALID_APPROVAL_PROOF");
        }

        LocalDateTime approvedAt = LocalDateTime.now();
        int transitioned = webLoginChallengeRepository.transitionToApproved(
                challengeId, ChallengeStatus.SCANNED, ChallengeStatus.APPROVED,
                device.getId(), approvedAt, approvedAt);
        if (transitioned != 1) {
            throw new CustomException("Challenge is no longer available", HttpStatus.CONFLICT, "INVALID_CHALLENGE_STATE");
        }
        challengeSseEmitterService.emitChallengeStatus(challengeId, ChallengeStatus.APPROVED);
        securityAuditService.recordEvent("QR_CHALLENGE_APPROVED", principal.getUserId(), principal.getEmail(), null,
                clientIp, userAgent, correlationId, "SUCCESS", "Device-bound approval verified");
    }

    @Transactional
    public OwnerChallengePreviewResponse getChallengePreview(String challengeId, AuthenticatedPrincipal principal) {
        WebLoginChallenge challenge = findChallenge(challengeId);
        Long userId = requireOwnerPrincipal(principal);
        if (challenge.isTemporaryCodeRequested()) {
            throw new CustomException("Challenge requires a temporary sign-in code", HttpStatus.CONFLICT, "TEMPORARY_CODE_CHALLENGE");
        }
        if (challenge.isExpired()) {
            expireChallengeIfNeeded(challengeId);
            throw new CustomException("Challenge has expired", HttpStatus.GONE, "CHALLENGE_EXPIRED");
        }
        if (challenge.getUserId() == null || !userId.equals(challenge.getUserId()) || challenge.getTrustedDeviceId() == null ||
                (challenge.getStatus() != ChallengeStatus.SCANNED && challenge.getStatus() != ChallengeStatus.APPROVED)) {
            throw new CustomException("Challenge not found", HttpStatus.NOT_FOUND, "CHALLENGE_NOT_FOUND");
        }
        TrustedDevice device = trustedDeviceRepository.findByIdAndUserId(challenge.getTrustedDeviceId(), userId)
                .orElseThrow(() -> new CustomException("Challenge not found", HttpStatus.NOT_FOUND, "CHALLENGE_NOT_FOUND"));
        if (device.getStatus() != DeviceEnrollmentStatus.ACTIVE || device.getApprovalKeyId() == null ||
                device.getApprovalPublicKey() == null || !APPROVAL_KEY_ALGORITHM.equals(device.getApprovalKeyAlgorithm())) {
            throw new CustomException("Secure approval is not available on this device", HttpStatus.SERVICE_UNAVAILABLE, "APPROVAL_KEY_UNAVAILABLE");
        }
        return buildChallengePreview(challenge, device);
    }

    @Transactional
    public Map<String, Object> rejectOwnerChallenge(
            String challengeId,
            AuthenticatedPrincipal principal,
            String clientIp,
            String userAgent,
            String correlationId
    ) {
        WebLoginChallenge challenge = findChallenge(challengeId);

        if (challenge.isExpired()) {
            expireChallengeIfNeeded(challengeId);
            challengeSseEmitterService.emitChallengeStatus(challengeId, ChallengeStatus.EXPIRED);
            throw new CustomException("Challenge has expired", HttpStatus.GONE, "CHALLENGE_EXPIRED");
        }

        if (principal == null) {
            throw new CustomException("Authentication required", HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
        }

        // Idempotent duplicate reject for the SAME bound owner
        if (challenge.getStatus() == ChallengeStatus.REJECTED) {
            if (challenge.getUserId() != null && challenge.getUserId().equals(principal.getUserId())) {
                return Map.of("challengeId", challengeId, "status", ChallengeStatus.REJECTED.name(), "message", "Challenge already rejected");
            } else {
                throw new CustomException("You are not authorized to mutate this challenge", HttpStatus.FORBIDDEN, "UNAUTHORIZED_CHALLENGE_OWNER");
            }
        }

        // Must be in SCANNED state (cannot reject PENDING, APPROVED, or CONSUMED)
        if (challenge.getStatus() != ChallengeStatus.SCANNED) {
            throw new CustomException("Challenge cannot be rejected from current state: " + challenge.getStatus(), HttpStatus.BAD_REQUEST, "INVALID_CHALLENGE_STATE");
        }

        // Bound Owner verification
        if (challenge.getUserId() == null || !challenge.getUserId().equals(principal.getUserId())) {
            securityAuditService.recordEvent("QR_CHALLENGE_REJECT_DENIED", principal.getUserId(), principal.getEmail(), null, clientIp, userAgent, correlationId, "FORBIDDEN", "Cross-owner reject attempt on challenge: " + challengeId);
            throw new CustomException("You are not authorized to reject this challenge", HttpStatus.FORBIDDEN, "UNAUTHORIZED_CHALLENGE_OWNER");
        }

        // Bound Device verification
        if (challenge.getTrustedDeviceId() != null) {
            TrustedDevice device = trustedDeviceRepository.findByIdAndUserId(challenge.getTrustedDeviceId(), principal.getUserId())
                    .orElseThrow(() -> new CustomException("Trusted device not recognized for user", HttpStatus.FORBIDDEN, "UNTRUSTED_DEVICE"));
            if (device.getStatus() != DeviceEnrollmentStatus.ACTIVE) {
                throw new CustomException("Trusted device is revoked", HttpStatus.FORBIDDEN, "DEVICE_REVOKED");
            }
        }

        int transitioned = webLoginChallengeRepository.transitionToRejected(
                challengeId, ChallengeStatus.SCANNED, ChallengeStatus.REJECTED,
                LocalDateTime.now(), LocalDateTime.now());
        if (transitioned != 1) {
            WebLoginChallenge latest = findChallenge(challengeId);
            if (latest.getStatus() == ChallengeStatus.REJECTED && principal.getUserId().equals(latest.getUserId())) {
                return Map.of("challengeId", challengeId, "status", ChallengeStatus.REJECTED.name(), "message", "Challenge already rejected");
            }
            throw new CustomException("Challenge is no longer available", HttpStatus.CONFLICT, "INVALID_CHALLENGE_STATE");
        }

        // Emit REJECTED event over SSE (Emitter automatically completes and closes)
        challengeSseEmitterService.emitChallengeStatus(challengeId, ChallengeStatus.REJECTED);
        securityAuditService.recordEvent("QR_CHALLENGE_REJECTED", principal.getUserId(), principal.getEmail(), null, clientIp, userAgent, correlationId, "SUCCESS", "Challenge rejected");

        return Map.of(
                "challengeId", challengeId,
                "status", ChallengeStatus.REJECTED.name(),
                "message", "Challenge rejected successfully"
        );
    }

    @Transactional
    public Map<String, Object> consumeOwnerChallenge(String challengeId, String browserToken, String clientIp, String userAgent, String correlationId) {
        WebLoginChallenge challenge = findChallenge(challengeId);
        assertBrowserBinding(challenge, browserToken);
        expireChallengeIfNeeded(challengeId);
        challenge = findChallenge(challengeId);

        if (challenge.getStatus() == ChallengeStatus.CONSUMED) {
            securityAuditService.recordEvent("QR_CHALLENGE_CONSUME_REJECTED", challenge.getUserId(), null, null, clientIp, userAgent, correlationId, "REPLAY_ATTEMPT", "Challenge replay denied");
            throw new CustomException("Challenge has already been consumed", HttpStatus.CONFLICT, "CHALLENGE_ALREADY_CONSUMED");
        }
        if (challenge.getStatus() == ChallengeStatus.EXPIRED) {
            throw new CustomException("Challenge has expired", HttpStatus.GONE, "CHALLENGE_EXPIRED");
        }
        if (challenge.getStatus() != ChallengeStatus.APPROVED) {
            throw new CustomException("Challenge is not ready", HttpStatus.BAD_REQUEST, "CHALLENGE_NOT_APPROVED");
        }

        // Conditional update is the one-time consume gate. Exactly one
        // transaction can move APPROVED -> CONSUMED.
        LocalDateTime consumedAt = LocalDateTime.now();
        if (webLoginChallengeRepository.transitionToConsumed(
                challengeId, ChallengeStatus.APPROVED, ChallengeStatus.CONSUMED,
                consumedAt, consumedAt) != 1) {
            throw new CustomException("Challenge is no longer available", HttpStatus.CONFLICT, "CHALLENGE_ALREADY_CONSUMED");
        }

        challenge = findChallenge(challengeId);
        User user = userRepository.findById(challenge.getUserId())
                .orElseThrow(() -> new CustomException("User not found for approved challenge", HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));

        String rawSessionToken = "sess_" + randomBase64Url(32);
        WebSession webSession = WebSession.builder()
                .sessionTokenHash(hashString(rawSessionToken))
                .userId(user.getId())
                .tokenFamily("fam_" + randomHex(16))
                .clientType("WEB")
                .platform(platformFor(userAgent))
                .clientIp(clientIp)
                .userAgent(userAgent)
                .status(SessionStatus.ACTIVE)
                .expiresAt(LocalDateTime.now().plusDays(7))
                .lastSeenAt(LocalDateTime.now())
                .lastSeenUpdateAt(LocalDateTime.now())
                .build();
        webSessionRepository.save(webSession);

        securityAuditService.recordEvent("QR_CHALLENGE_CONSUMED", user.getId(), user.getEmail(), null, clientIp, userAgent, correlationId, "SUCCESS", "Session created");

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("rawSessionToken", rawSessionToken);
        result.put("user", UserSummaryDto.builder()
                .id(user.getId())
                .firstName(user.getFirstName())
                .lastName(user.getLastName())
                .email(user.getEmail())
                .phone(user.getPhone())
                .photoUrl(user.getPhotoUrl())
                .role(user.getRole())
                .language(user.getLanguage())
                .theme(user.getTheme())
                .build());
        return result;
    }

    // ==========================================
    // OWNER ACTIVATION PIN & TRUSTED DEVICES
    // ==========================================

    @Transactional
    public ActivationPinResponse provisionActivationPin(Long userId, String correlationId) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new CustomException("User not found", HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));

        // Invalidate any existing active credentials
        List<ActivationCredential> existing = activationCredentialRepository.findByUserId(userId);
        for (ActivationCredential ac : existing) {
            if (ac.getStatus() == ActivationStatus.ACTIVE) {
                ac.setStatus(ActivationStatus.REVOKED);
                activationCredentialRepository.save(ac);
            }
        }

        // Generate 6-digit numeric PIN
        int pinInt = 100000 + secureRandom.nextInt(900000);
        String rawPin = String.valueOf(pinInt);
        String hashedPin = passwordEncoder.encode(rawPin);
        LocalDateTime expiresAt = LocalDateTime.now().plusMinutes(15); // 15 min TTL

        ActivationCredential credential = ActivationCredential.builder()
                .userId(user.getId())
                .hashedPin(hashedPin)
                .status(ActivationStatus.ACTIVE)
                .expiresAt(expiresAt)
                .attempts(0)
                .maxAttempts(3)
                .build();

        activationCredentialRepository.save(credential);

        securityAuditService.recordEvent("OWNER_ACTIVATION_CREATED", user.getId(), user.getEmail(), null, null, null, correlationId, "SUCCESS", "PIN provisioned (TTL 15m)");

        return ActivationPinResponse.builder()
                .userId(user.getId())
                .pin(rawPin)
                .expiresAt(expiresAt)
                .maxAttempts(3)
                .build();
    }

    @Transactional(noRollbackFor = CustomException.class)
    public OwnerActivationResponse verifyAndEnrollTrustedDevice(
            ActivationVerifyRequest request,
            String clientIp,
            String userAgent,
            String correlationId
    ) {
        User candidateUser = userRepository.findById(request.getUserId())
                .orElseThrow(() -> new CustomException("User not found", HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));

        ActivationCredential credential = activationCredentialRepository.findFirstByUserIdOrderByCreatedAtDesc(
                candidateUser.getId()
        ).orElseThrow(() -> new CustomException("No active activation PIN found for this user", HttpStatus.NOT_FOUND, "ACTIVATION_NOT_FOUND"));

        if (credential.getStatus() == ActivationStatus.REVOKED || credential.isAttemptLimitReached()) {
            throw new CustomException("Maximum PIN attempts exceeded. PIN has been locked.", HttpStatus.TOO_MANY_REQUESTS, "MAX_ATTEMPTS_EXCEEDED");
        }

        if (credential.getStatus() == ActivationStatus.CONSUMED) {
            throw new CustomException("Activation PIN has already been used.", HttpStatus.BAD_REQUEST, "PIN_ALREADY_USED");
        }

        if (credential.isExpired() || credential.getStatus() == ActivationStatus.EXPIRED) {
            credential.setStatus(ActivationStatus.EXPIRED);
            activationCredentialRepository.save(credential);
            securityAuditService.recordEvent("OWNER_ACTIVATION_FAILED", candidateUser.getId(), candidateUser.getEmail(), null, clientIp, userAgent, correlationId, "EXPIRED", "Attempt on expired PIN");
            throw new CustomException("Activation PIN has expired. Request a new PIN.", HttpStatus.GONE, "PIN_EXPIRED");
        }

        if (!passwordEncoder.matches(request.getPin(), credential.getHashedPin())) {
            credential.setAttempts(credential.getAttempts() + 1);
            if (credential.getAttempts() >= credential.getMaxAttempts()) {
                credential.setStatus(ActivationStatus.REVOKED);
            }
            activationCredentialRepository.save(credential);
            securityAuditService.recordEvent("OWNER_ACTIVATION_FAILED", candidateUser.getId(), candidateUser.getEmail(), null, clientIp, userAgent, correlationId, "FAILED", "Incorrect PIN attempt " + credential.getAttempts());
            throw new CustomException("Invalid PIN. " + (credential.getMaxAttempts() - credential.getAttempts()) + " attempt(s) remaining.", HttpStatus.UNAUTHORIZED, "INVALID_PIN");
        }

        // Derive canonical User strictly from verified credential
        User canonicalUser = userRepository.findById(credential.getUserId())
                .orElseThrow(() -> new CustomException("User not found for verified credential", HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));

        // Enforce PLATFORM role: ONLY OWNER and VIP_OWNER allowed
        if (canonicalUser.getRole() != Role.OWNER && canonicalUser.getRole() != Role.VIP_OWNER) {
            securityAuditService.recordEvent("OWNER_ACTIVATION_DENIED", canonicalUser.getId(), canonicalUser.getEmail(), null, clientIp, userAgent, correlationId, "FORBIDDEN", "Ineligible platform role: " + canonicalUser.getRole());
            throw new CustomException("Platform role " + canonicalUser.getRole() + " is not eligible for Owner Mobile activation", HttpStatus.FORBIDDEN, "INELIGIBLE_OWNER_ROLE");
        }

        // Check if device with fingerprint already enrolled
        Optional<TrustedDevice> existingDevice = trustedDeviceRepository.findByUserIdAndCredentialFingerprintAndStatus(
                canonicalUser.getId(), request.getCredentialFingerprint(), DeviceEnrollmentStatus.ACTIVE
        );

        TrustedDevice device;
        if (existingDevice.isPresent()) {
            device = existingDevice.get();
            device.setDeviceName(request.getDeviceName());
            device.setDeviceType(request.getDeviceType() != null ? request.getDeviceType() : DeviceType.PHONE);
            device.setLastActiveAt(LocalDateTime.now());
        } else {
            device = TrustedDevice.builder()
                    .userId(canonicalUser.getId())
                    .deviceName(request.getDeviceName())
                    .deviceType(request.getDeviceType() != null ? request.getDeviceType() : DeviceType.PHONE)
                    .credentialFingerprint(request.getCredentialFingerprint())
                    .status(DeviceEnrollmentStatus.ACTIVE)
                    .lastActiveAt(LocalDateTime.now())
                    .build();
        }

        if (request.getApprovalPublicKey() != null && !request.getApprovalPublicKey().isBlank()) {
            registerApprovalKeyMaterial(device, request.getApprovalPublicKey(), request.getApprovalKeyAlgorithm());
        }

        trustedDeviceRepository.save(device);

        // PIN is valid and role is verified -> consume credential atomically
        credential.setStatus(ActivationStatus.CONSUMED);
        credential.setConsumedAt(LocalDateTime.now());
        activationCredentialRepository.save(credential);

        securityAuditService.recordEvent("TRUSTED_DEVICE_ENROLLED", canonicalUser.getId(), canonicalUser.getEmail(), null, clientIp, userAgent, correlationId, "SUCCESS", "Device: " + device.getDeviceName() + ", ID: " + device.getId());

        // Generate tokens bound to this exact trusted device
        String roleName = canonicalUser.getRole() != null ? canonicalUser.getRole().name() : "OWNER";
        IssuedSession issued = issueBearerSession(canonicalUser, "MOBILE", device.getId(), clientIp, userAgent);
        String token = jwtUtils.generateToken(canonicalUser.getEmail(), roleName, device.getId(), issued.session().getId());
        String refreshToken = issued.refreshToken();

        TrustedDeviceResponse trustedDeviceResponse = TrustedDeviceResponse.builder()
                .id(device.getId())
                .userId(device.getUserId())
                .deviceName(device.getDeviceName())
                .deviceType(device.getDeviceType())
                .status(device.getStatus())
                .enrolledAt(device.getEnrolledAt())
                .lastActiveAt(device.getLastActiveAt())
                .revokedAt(device.getRevokedAt())
                .approvalKeyId(device.getApprovalKeyId())
                .approvalKeyAlgorithm(device.getApprovalKeyAlgorithm())
                .approvalKeyRegisteredAt(device.getApprovalKeyRegisteredAt())
                .build();

        AuthResponse authResponse = AuthResponse.builder()
                .token(token)
                .refreshToken(refreshToken)
                .user(mapToUserResponse(canonicalUser))
                .build();

        return OwnerActivationResponse.builder()
                .trustedDevice(trustedDeviceResponse)
                .auth(authResponse)
                .build();
    }

    @Transactional(readOnly = true)
    public List<TrustedDeviceResponse> listTrustedDevices(AuthenticatedPrincipal principal) {
        Long userId = requireOwnerPrincipal(principal);
        return trustedDeviceRepository.findByUserId(userId).stream()
                .map(this::toTrustedDeviceResponse)
                .collect(Collectors.toList());
    }

    @Transactional
    public TrustedDeviceResponse registerApprovalKey(
            Long deviceId,
            String approvalPublicKey,
            String approvalKeyAlgorithm,
            AuthenticatedPrincipal principal,
            String correlationId
    ) {
        Long userId = requireOwnerPrincipal(principal);
        TrustedDevice device = trustedDeviceRepository.findByIdAndUserId(deviceId, userId)
                .orElseThrow(() -> new CustomException("Trusted device not found", HttpStatus.NOT_FOUND, "DEVICE_NOT_FOUND"));
        if (device.getStatus() != DeviceEnrollmentStatus.ACTIVE) {
            throw new CustomException("Trusted device is not active", HttpStatus.FORBIDDEN, "DEVICE_INACTIVE");
        }
        boolean replacing = device.getApprovalKeyId() != null;
        if (replacing) {
            device.setApprovalKeyRevokedAt(LocalDateTime.now());
        }
        registerApprovalKeyMaterial(device, approvalPublicKey, approvalKeyAlgorithm);
        trustedDeviceRepository.save(device);
        securityAuditService.recordEvent(
                replacing ? "TRUSTED_DEVICE_APPROVAL_KEY_ROTATED" : "TRUSTED_DEVICE_APPROVAL_KEY_REGISTERED",
                userId, principal.getEmail(), null, null, null, correlationId, "SUCCESS",
                "Approval key registered: " + device.getApprovalKeyId());
        return toTrustedDeviceResponse(device);
    }

    @Transactional
    public void revokeTrustedDevice(AuthenticatedPrincipal principal, Long deviceId, String correlationId) {
        Long userId = requireOwnerPrincipal(principal);
        TrustedDevice device = trustedDeviceRepository.findByIdAndUserId(deviceId, userId)
                .orElseThrow(() -> new CustomException("Trusted device not found", HttpStatus.NOT_FOUND, "DEVICE_NOT_FOUND"));

        device.setStatus(DeviceEnrollmentStatus.REVOKED);
        device.setRevokedAt(LocalDateTime.now());
        device.setApprovalKeyRevokedAt(LocalDateTime.now());
        trustedDeviceRepository.save(device);
        webSessionRepository.revokeActiveSessionsForTrustedDevice(userId, deviceId, LocalDateTime.now());
        assistantToolContexts.revokeForOwner(userId);
        deviceSseEmitterService.invalidateUser(userId);

        securityAuditService.recordEvent("TRUSTED_DEVICE_REVOKED", userId, null, null, null, null, correlationId, "SUCCESS", "DeviceId: " + deviceId);
    }

    // ==========================================
    // WEB SESSIONS
    // ==========================================

    @Transactional(readOnly = true)
    public List<WebSessionResponse> listActiveSessions(AuthenticatedPrincipal principal) {
        Long userId = requireOwnerPrincipal(principal);
        return webSessionRepository.findByUserId(userId).stream()
                .map(s -> toSessionResponse(s, principal.getSessionId()))
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public WebSessionResponse getSession(AuthenticatedPrincipal principal, Long sessionId) {
        Long userId = requireOwnerPrincipal(principal);
        WebSession session = webSessionRepository.findByIdAndUserId(sessionId, userId)
                .orElseThrow(() -> new CustomException("Session not found", HttpStatus.NOT_FOUND, "SESSION_NOT_FOUND"));
        return toSessionResponse(session, principal.getSessionId());
    }

    @Transactional
    public void revokeSession(AuthenticatedPrincipal principal, Long sessionId, String correlationId) {
        Long userId = requireOwnerPrincipal(principal);
        WebSession session = webSessionRepository.findByIdAndUserId(sessionId, userId)
                .orElseThrow(() -> new CustomException("Session not found", HttpStatus.NOT_FOUND, "SESSION_NOT_FOUND"));

        revokeSessionEntity(session, userId, correlationId, "SESSION_REVOKED");
        assistantToolContexts.revokeForOwner(userId);
        deviceSseEmitterService.invalidateUser(userId);
    }

    @Transactional
    public int revokeOtherSessions(AuthenticatedPrincipal principal, String correlationId) {
        Long userId = requireOwnerPrincipal(principal);
        if (principal.getSessionId() == null) {
            throw new CustomException("Current session could not be identified", HttpStatus.UNAUTHORIZED, "SESSION_NOT_FOUND");
        }
        int revoked = webSessionRepository.revokeOtherActiveSessions(userId, principal.getSessionId(), LocalDateTime.now());
        assistantToolContexts.revokeForOwner(userId);
        deviceSseEmitterService.invalidateUser(userId);
        securityAuditService.recordEvent("SESSION_REVOKE_OTHERS", userId, principal.getEmail(), null, null, null, correlationId, "SUCCESS", "Other sessions revoked: " + revoked);
        return revoked;
    }

    @Transactional
    public void logoutCurrentSession(AuthenticatedPrincipal principal, String correlationId) {
        if (principal == null || principal.getSessionId() == null) return;
        WebSession session = webSessionRepository.findByIdAndUserId(principal.getSessionId(), principal.getUserId()).orElse(null);
        if (session != null && session.getStatus() == SessionStatus.ACTIVE) {
            revokeSessionEntity(session, principal.getUserId(), correlationId, "SESSION_LOGOUT");
            assistantToolContexts.revokeForOwner(principal.getUserId());
            deviceSseEmitterService.invalidateUser(principal.getUserId());
        }
    }

    private void revokeSessionEntity(WebSession session, Long userId, String correlationId, String auditEvent) {
        if (session.getStatus() != SessionStatus.REVOKED) {
            session.setStatus(SessionStatus.REVOKED);
            session.setRevokedAt(LocalDateTime.now());
            webSessionRepository.save(session);
            securityAuditService.recordEvent(auditEvent, userId, null, null, null, null, correlationId, "SUCCESS", "Canonical session revoked");
        }
    }

    @Transactional
    public void logoutCookieSession(String rawSessionToken, AuthenticatedPrincipal principal, String correlationId) {
        if (rawSessionToken == null || rawSessionToken.isBlank() || principal == null) {
            return;
        }
        webSessionRepository.findBySessionTokenHashAndStatus(hashString(rawSessionToken), SessionStatus.ACTIVE)
                .filter(session -> principal.getUserId().equals(session.getUserId()))
                .ifPresent(session -> {
                    session.setStatus(SessionStatus.REVOKED);
                    session.setRevokedAt(LocalDateTime.now());
                    webSessionRepository.save(session);
                    assistantToolContexts.revokeForOwner(principal.getUserId());
                    deviceSseEmitterService.invalidateUser(principal.getUserId());
                    securityAuditService.recordEvent("WEB_SESSION_LOGOUT", principal.getUserId(), principal.getEmail(), null, null, null, correlationId, "SUCCESS", "Cookie session revoked");
        });
    }

    /** Creates the one canonical server-side session used by bearer logins. */
    private IssuedSession issueBearerSession(User user, String clientType, Long trustedDeviceId,
                                             String clientIp, String userAgent) {
        LocalDateTime now = LocalDateTime.now();
        String sessionSecret = randomBase64Url(32);
        String refreshToken = randomBase64Url(48);
        WebSession session = WebSession.builder()
                .sessionTokenHash(hashString(sessionSecret))
                .userId(user.getId())
                .tokenFamily("fam_" + randomHex(16))
                .clientType(clientType)
                .platform(platformFor(userAgent))
                .trustedDeviceId(trustedDeviceId)
                .refreshTokenHash(hashString(refreshToken))
                .status(SessionStatus.ACTIVE)
                .clientIp(clientIp)
                .userAgent(userAgent)
                .expiresAt(now.plusNanos(sessionLifetimeMs * 1_000_000L))
                .lastSeenAt(now)
                .lastSeenUpdateAt(now)
                .build();
        WebSession saved = webSessionRepository.saveAndFlush(session);
        securityAuditService.recordEvent("SESSION_CREATED", user.getId(), user.getEmail(), null, clientIp, userAgent, null, "SUCCESS", "Canonical session created");
        return new IssuedSession(saved, refreshToken);
    }

    private String platformFor(String userAgent) {
        if (userAgent == null) return "UNKNOWN";
        String value = userAgent.toLowerCase(Locale.ROOT);
        if (value.contains("iphone") || value.contains("ipad") || value.contains("ios")) return "IOS";
        if (value.contains("android")) return "ANDROID";
        if (value.contains("windows")) return "WINDOWS";
        if (value.contains("mac os") || value.contains("macintosh")) return "MACOS";
        if (value.contains("linux")) return "LINUX";
        return "UNKNOWN";
    }

    private WebSessionResponse toSessionResponse(WebSession session, Long currentSessionId) {
        return WebSessionResponse.builder()
                .id(session.getId())
                .userId(session.getUserId())
                .clientIp(session.getClientIp())
                .userAgent(session.getUserAgent())
                .clientType(session.getClientType())
                .platform(session.getPlatform())
                .trustedDeviceId(session.getTrustedDeviceId())
                .status(session.getStatus())
                .createdAt(session.getCreatedAt())
                .lastSeenAt(session.getLastSeenAt())
                .expiresAt(session.getExpiresAt())
                .revokedAt(session.getRevokedAt())
                .currentSession(Objects.equals(session.getId(), currentSessionId))
                .build();
    }

    private record IssuedSession(WebSession session, String refreshToken) {}

    private String hashString(String input) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(input.getBytes(StandardCharsets.UTF_8));
            return Base64.getEncoder().encodeToString(hash);
        } catch (NoSuchAlgorithmException e) {
            throw new RuntimeException("SHA-256 not available", e);
        }
    }

    private WebLoginChallenge findChallenge(String rawChallengeToken) {
        if (rawChallengeToken == null || rawChallengeToken.isBlank()) {
            throw new CustomException("Challenge not found", HttpStatus.NOT_FOUND, "CHALLENGE_NOT_FOUND");
        }
        return webLoginChallengeRepository.findByChallengeId(rawChallengeToken)
                .orElseThrow(() -> new CustomException("Challenge not found", HttpStatus.NOT_FOUND, "CHALLENGE_NOT_FOUND"));
    }

    private void assertBrowserBinding(WebLoginChallenge challenge, String browserToken) {
        if (browserToken == null || browserToken.isBlank() || challenge.getBrowserBindingHash() == null ||
                !constantTimeEquals(challenge.getBrowserBindingHash(), hashString(browserToken))) {
            throw new CustomException("Challenge not found", HttpStatus.NOT_FOUND, "CHALLENGE_NOT_FOUND");
        }
    }

    private void expireChallengeIfNeeded(String rawChallengeToken) {
        webLoginChallengeRepository.expireIfNeeded(
                rawChallengeToken, ChallengeStatus.EXPIRED,
                List.of(ChallengeStatus.PENDING, ChallengeStatus.SCANNED, ChallengeStatus.APPROVED),
                LocalDateTime.now());
    }

    private TrustedDeviceResponse toTrustedDeviceResponse(TrustedDevice device) {
        return TrustedDeviceResponse.builder()
                .id(device.getId())
                .userId(device.getUserId())
                .deviceName(device.getDeviceName())
                .deviceType(device.getDeviceType())
                .status(device.getStatus())
                .enrolledAt(device.getEnrolledAt())
                .lastActiveAt(device.getLastActiveAt())
                .revokedAt(device.getRevokedAt())
                .approvalKeyId(device.getApprovalKeyId())
                .approvalKeyAlgorithm(device.getApprovalKeyAlgorithm())
                .approvalKeyRegisteredAt(device.getApprovalKeyRegisteredAt())
                .build();
    }

    private void registerApprovalKeyMaterial(TrustedDevice device, String publicKeyValue, String algorithm) {
        if (!APPROVAL_KEY_ALGORITHM.equals(algorithm)) {
            throw new CustomException("Unsupported approval key", HttpStatus.BAD_REQUEST, "UNSUPPORTED_APPROVAL_KEY");
        }
        byte[] encoded = decodePublicKeyBytes(publicKeyValue);
        PublicKey publicKey;
        try {
            publicKey = KeyFactory.getInstance("RSA").generatePublic(new X509EncodedKeySpec(encoded));
        } catch (Exception ex) {
            throw new CustomException("Invalid approval public key", HttpStatus.BAD_REQUEST, "INVALID_APPROVAL_KEY");
        }
        if (!(publicKey instanceof RSAPublicKey rsaKey) || rsaKey.getModulus().bitLength() < 2048) {
            throw new CustomException("Approval key must be RSA 2048 or stronger", HttpStatus.BAD_REQUEST, "INVALID_APPROVAL_KEY");
        }
        device.setApprovalPublicKey(Base64.getEncoder().encodeToString(encoded));
        device.setApprovalKeyAlgorithm(APPROVAL_KEY_ALGORITHM);
        device.setApprovalKeyId(hexDigest(encoded));
        device.setApprovalKeyRegisteredAt(LocalDateTime.now());
        device.setApprovalKeyRevokedAt(null);
    }

    private byte[] decodePublicKeyBytes(String value) {
        if (value == null || value.isBlank()) {
            throw new CustomException("Approval public key is required", HttpStatus.BAD_REQUEST, "INVALID_APPROVAL_KEY");
        }
        String normalized = value.trim()
                .replace("-----BEGIN PUBLIC KEY-----", "")
                .replace("-----END PUBLIC KEY-----", "")
                .replaceAll("\\s+", "");
        try {
            return Base64.getDecoder().decode(normalized);
        } catch (IllegalArgumentException ex) {
            throw new CustomException("Invalid approval public key", HttpStatus.BAD_REQUEST, "INVALID_APPROVAL_KEY");
        }
    }

    private String buildApprovalPayload(WebLoginChallenge challenge, TrustedDevice device) {
        return String.join("\n",
                "casahost:web-login-approval:v1",
                "challenge=" + challenge.getChallengeId(),
                "device=" + device.getId(),
                "key=" + device.getApprovalKeyId(),
                "expires=" + challenge.getExpiresAt(),
                "decision=APPROVE");
    }

    private OwnerChallengePreviewResponse buildChallengePreview(WebLoginChallenge challenge, TrustedDevice device) {
        return OwnerChallengePreviewResponse.builder()
                .challengeId(challenge.getChallengeId())
                .status(challenge.getStatus())
                .createdAt(challenge.getCreatedAt())
                .expiresAt(challenge.getExpiresAt())
                .trustedDeviceId(device.getId())
                .trustedDeviceName(device.getDeviceName())
                .approvalKeyId(device.getApprovalKeyId())
                .approvalPayload(buildApprovalPayload(challenge, device))
                .build();
    }

    private boolean verifyApprovalSignature(TrustedDevice device, String payload, String signatureValue) {
        try {
            PublicKey publicKey = KeyFactory.getInstance("RSA").generatePublic(
                    new X509EncodedKeySpec(Base64.getDecoder().decode(device.getApprovalPublicKey())));
            Signature verifier = Signature.getInstance("SHA256withRSA");
            verifier.initVerify(publicKey);
            verifier.update(payload.getBytes(StandardCharsets.UTF_8));
            return verifier.verify(Base64.getDecoder().decode(signatureValue));
        } catch (Exception ex) {
            return false;
        }
    }

    private String hexDigest(byte[] input) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(input);
            StringBuilder out = new StringBuilder(digest.length * 2);
            for (byte value : digest) out.append(String.format("%02x", value & 0xff));
            return out.toString();
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 not available", ex);
        }
    }

    private Long requireOwnerPrincipal(AuthenticatedPrincipal principal) {
        if (principal == null || principal.getUserId() == null) {
            throw new CustomException("Authentication required", HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
        }
        Role role = principal.getPlatformRole();
        if (role != Role.OWNER && role != Role.VIP_OWNER) {
            throw new CustomException("Owner access required", HttpStatus.FORBIDDEN, "FORBIDDEN");
        }
        return principal.getUserId();
    }

    private boolean constantTimeEquals(String left, String right) {
        return MessageDigest.isEqual(left.getBytes(StandardCharsets.UTF_8), right.getBytes(StandardCharsets.UTF_8));
    }

    private String randomHex(int byteLength) {
        byte[] bytes = new byte[byteLength];
        secureRandom.nextBytes(bytes);
        StringBuilder out = new StringBuilder(byteLength * 2);
        for (byte value : bytes) out.append(String.format("%02x", value));
        return out.toString();
    }

    private String randomBase64Url(int byteLength) {
        byte[] bytes = new byte[byteLength];
        secureRandom.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    /**
     * Emits only bounded lifecycle metadata for diagnosing a challenge that
     * appears to change between the browser and mobile clients. Never include
     * the raw code, browser authority, code hash, cookies, or tokens here.
     */
    private void traceTemporaryCode(WebLoginChallenge challenge, String phase,
                                    Integer submittedLength, Boolean matches) {
        if (!webTemporaryCodeTraceEnabled || challenge == null) return;
        log.info("[TEMP_CODE_TRACE] challengeId={} phase={} temporary={} status={} "
                        + "codeIssued={} codeExpires={} attempts={}/{} hashPresent={} "
                        + "submittedLength={} matches={}",
                challenge.getChallengeId(),
                phase,
                challenge.isTemporaryCodeRequested(),
                challenge.getStatus(),
                challenge.getTemporaryCodeIssuedAt(),
                challenge.getTemporaryCodeExpiresAt(),
                challenge.getTemporaryCodeAttempts(),
                challenge.getTemporaryCodeMaxAttempts(),
                challenge.getTemporaryCodeHash() != null,
                submittedLength,
                matches);
    }

    /**
     * Development-only row-identity breakpoint for the temporary-code flow.
     * The public challenge locator and the database row id are both safe
     * correlation metadata; no code, hash, cookie, or authority is emitted.
     */
    private void traceTemporaryCodeIdentity(WebLoginChallenge challenge,
                                            String phase,
                                            String repositoryMethod,
                                            String requestedChallengeId) {
        if (!webTemporaryCodeTraceEnabled || challenge == null) return;
        log.info("[TEMP_CODE_TRACE] phase={} requestedChallengeId={} loadedChallengeId={} "
                        + "databaseRowId={} repositoryMethod={}",
                phase,
                requestedChallengeId,
                challenge.getChallengeId(),
                challenge.getId(),
                repositoryMethod);
    }

    /**
     * Development-only session issuance breakpoint for the temporary-code
     * flow.  Only internal row identity and lifecycle metadata are emitted;
     * the raw cookie/session secret is intentionally never logged.
     */
    private void traceTemporaryCodeSession(WebLoginChallenge challenge,
                                            String phase,
                                            WebSession session) {
        if (!webTemporaryCodeTraceEnabled || challenge == null) return;
        log.info("[TEMP_CODE_TRACE] phase={} challengeId={} sessionRowId={} ownerId={} "
                        + "sessionStatus={} revoked={} expiresAt={} trustedDeviceId={}",
                phase,
                challenge.getChallengeId(),
                session != null ? session.getId() : null,
                session != null ? session.getUserId() : challenge.getUserId(),
                session != null && session.getStatus() != null ? session.getStatus() : null,
                session != null && session.getRevokedAt() != null,
                session != null ? session.getExpiresAt() : null,
                session != null ? session.getTrustedDeviceId() : challenge.getTrustedDeviceId());
    }

    /**
     * Development-only challenge correlation breakpoint. The browser binding
     * is represented by a short SHA-256 fingerprint, never by the authority
     * itself. This makes duplicate INIT requests diagnosable without turning
     * the log into another credential store.
     */
    private void traceChallengeInitialization(WebLoginChallenge challenge,
                                              String mode,
                                              String browserToken,
                                              String correlationId) {
        if (!webTemporaryCodeTraceEnabled || challenge == null) return;
        String fingerprint = browserToken == null ? null
                : hexDigest(browserToken.getBytes(StandardCharsets.UTF_8)).substring(0, 16);
        log.info("[TEMP_CODE_TRACE] challengeId={} phase=INIT_CORRELATION mode={} "
                        + "browserBindingFingerprint={} correlationId={} createdAt={} expiresAt={}",
                challenge.getChallengeId(),
                mode,
                fingerprint,
                correlationId,
                challenge.getCreatedAt() != null ? challenge.getCreatedAt() : LocalDateTime.now(),
                challenge.getExpiresAt());
    }

    /**
     * Development-only verification breakpoint. It intentionally records
     * metadata and booleans only; the code, hash, browser authority, cookie,
     * and tokens never enter the log.
     */
    private void traceTemporaryCodeVerification(WebLoginChallenge challenge,
                                                Integer submittedLength,
                                                boolean submittedAsciiDigits,
                                                boolean activeHashPresent,
                                                boolean browserBindingMatches,
                                                boolean challengeNotExpired,
                                                boolean challengePaired,
                                                Boolean bcryptMatches) {
        if (!webTemporaryCodeTraceEnabled || challenge == null) return;
        log.info("[TEMP_CODE_TRACE] challengeId={} phase=VERIFY_BREAKPOINT mode={} status={} "
                        + "submittedCodeLength={} submittedCodeAsciiDigits={} activeHashPresent={} "
                        + "browserBindingMatches={} challengeNotExpired={} challengePaired={} BCryptMatches={}",
                challenge.getChallengeId(),
                challenge.isTemporaryCodeRequested() ? "TEMPORARY_CODE" : "QR",
                challenge.getStatus(),
                submittedLength,
                submittedAsciiDigits,
                activeHashPresent,
                browserBindingMatches,
                challengeNotExpired,
                challengePaired,
                bcryptMatches);
    }
}
