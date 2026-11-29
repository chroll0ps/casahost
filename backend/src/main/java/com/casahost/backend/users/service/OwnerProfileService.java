package com.casahost.backend.users.service;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.common.security.AuthenticatedPrincipal;
import com.casahost.backend.users.dto.OwnerProfileResponse;
import com.casahost.backend.users.dto.OwnerProfileUpdateRequest;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.slf4j.MDC;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;

/**
 * Canonical, principal-scoped Owner profile application service.
 *
 * The service intentionally never accepts a caller-supplied user id and never
 * binds request JSON directly to the User entity.
 */
@Service
@RequiredArgsConstructor
public class OwnerProfileService {

    private final UserRepository userRepository;
    private final SecurityAuditService securityAuditService;

    @Transactional(readOnly = true)
    public OwnerProfileResponse getCurrentProfile(AuthenticatedPrincipal principal) {
        User user = findCurrentOwner(principal);
        return toResponse(user);
    }

    @Transactional
    public OwnerProfileResponse updateCurrentProfile(
            AuthenticatedPrincipal principal,
            OwnerProfileUpdateRequest request,
            String clientIp,
            String userAgent
    ) {
        User user = findCurrentOwner(principal);
        if (request.hasUnknownFields()) {
            throw new CustomException("Unsupported profile field", HttpStatus.BAD_REQUEST, "INVALID_PROFILE_FIELD");
        }
        List<String> changedFields = new ArrayList<>();

        if (request.getFirstName() != null) {
            String firstName = normalizeRequired(request.getFirstName(), "First name");
            if (!firstName.equals(user.getFirstName())) {
                user.setFirstName(firstName);
                changedFields.add("firstName");
            }
        }
        if (request.getLastName() != null) {
            String lastName = normalizeRequired(request.getLastName(), "Last name");
            if (!lastName.equals(user.getLastName())) {
                user.setLastName(lastName);
                changedFields.add("lastName");
            }
        }
        if (request.getPhone() != null) {
            String phone = normalizeOptional(request.getPhone(), "Phone number");
            if (!java.util.Objects.equals(phone, user.getPhone())) {
                user.setPhone(phone);
                changedFields.add("phone");
            }
        }
        if (request.getLanguage() != null) {
            String language = normalizeRequired(request.getLanguage(), "Language").toLowerCase(java.util.Locale.ROOT);
            if (!language.equals(user.getLanguage())) {
                user.setLanguage(language);
                changedFields.add("language");
            }
        }

        User updated = userRepository.save(user);
        if (!changedFields.isEmpty()) {
            securityAuditService.recordEvent(
                    "OWNER_PROFILE_UPDATED",
                    updated.getId(),
                    updated.getEmail(),
                    null,
                    clientIp,
                    userAgent,
                    correlationId(),
                    "SUCCESS",
                    "Changed fields: " + String.join(",", changedFields)
            );
        }
        return toResponse(updated);
    }

    private User findCurrentOwner(AuthenticatedPrincipal principal) {
        if (principal == null || principal.getUserId() == null) {
            throw new CustomException("Authentication required", HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
        }
        Role role = principal.getPlatformRole();
        if (role != Role.OWNER && role != Role.VIP_OWNER) {
            // Keep this route an Owner self-service contract. Administrative
            // user management remains under the explicit /api/users and
            // /api/admin routes.
            throw new CustomException("Owner access required", HttpStatus.FORBIDDEN, "FORBIDDEN_ROLE");
        }
        return userRepository.findById(principal.getUserId())
                .orElseThrow(() -> new CustomException("User not found", HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));
    }

    private String normalizeRequired(String value, String label) {
        String normalized = value == null ? "" : value.trim();
        if (normalized.isBlank()) {
            throw new CustomException(label + " cannot be blank", HttpStatus.UNPROCESSABLE_ENTITY, "INVALID_PROFILE_FIELD");
        }
        return normalized;
    }

    private String normalizeOptional(String value, String label) {
        String normalized = value == null ? null : value.trim();
        if (normalized != null && normalized.isBlank()) {
            return null;
        }
        return normalized;
    }

    private OwnerProfileResponse toResponse(User user) {
        String firstName = user.getFirstName() == null ? "" : user.getFirstName().trim();
        String lastName = user.getLastName() == null ? "" : user.getLastName().trim();
        String displayName = (firstName + " " + lastName).trim();
        if (displayName.isBlank()) {
            displayName = user.getEmail();
        }
        return OwnerProfileResponse.builder()
                .id(user.getId())
                .firstName(user.getFirstName())
                .lastName(user.getLastName())
                .displayName(displayName)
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

    private String correlationId() {
        String value = MDC.get(com.casahost.backend.common.security.CorrelationIdFilter.MDC_CORRELATION_ID_KEY);
        return value == null || value.isBlank() ? "unknown" : value;
    }
}
