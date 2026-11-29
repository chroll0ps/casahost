package com.casahost.backend.ai;

import com.casahost.backend.users.entity.Role;

import java.time.Instant;
import java.util.EnumSet;
import java.util.Set;
import java.util.UUID;

/**
 * Non-secret identity snapshot used by authorization and audit code.  The
 * generative service never receives a session cookie, password or bearer
 * credential through this projection.
 */
public record AssistantPrincipalV1(
        AssistantPrincipalType principalType,
        Long accountReference,
        Set<Role> roles,
        Long propertyId,
        UUID contextId,
        String permissionVersion,
        Instant issuedAt,
        Instant expiresAt) {

    public AssistantPrincipalV1 {
        principalType = principalType == null ? AssistantPrincipalType.UNKNOWN : principalType;
        roles = roles == null || roles.isEmpty()
                ? Set.of()
                : Set.copyOf(EnumSet.copyOf(roles));
        permissionVersion = permissionVersion == null ? "assistant_authorization_policy_v1" : permissionVersion;
    }

    public static AssistantPrincipalV1 from(Role role, Long accountReference, Long propertyId,
                                            UUID contextId, Instant issuedAt, Instant expiresAt) {
        AssistantPrincipalType type = switch (role == null ? Role.USER : role) {
            case OWNER -> AssistantPrincipalType.OWNER;
            case VIP_OWNER -> AssistantPrincipalType.VIP_OWNER;
            case SUPER_ADMIN, OPERATIONS_ADMIN, TECHNICAL_ADMIN, ADMIN -> AssistantPrincipalType.ADMINISTRATOR;
            case PROVIDER -> AssistantPrincipalType.SERVICE;
            case USER -> AssistantPrincipalType.UNKNOWN;
        };
        return new AssistantPrincipalV1(type, accountReference, role == null ? Set.of() : Set.of(role),
                propertyId, contextId, "assistant_authorization_policy_v1", issuedAt, expiresAt);
    }
}
