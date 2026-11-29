package com.casahost.backend.ai;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.UUID;

/**
 * The single Spring-side authorization gate for assistant tools.  Python and
 * provider prompts may preflight requests, but this service re-derives the
 * current account role and property membership for every call.
 */
@Service
public class AssistantAuthorizationService {
    public static final String POLICY_VERSION = "assistant_authorization_policy_v1";
    public static final String CONFIRMATION_POLICY_VERSION = AssistantConfirmationPolicyV3.VERSION;

    private final UserRepository users;
    private final OwnerPropertyAccessService propertyAccess;
    private final AssistantToolRegistry registry;
    private final AssistantAuthorizationMetrics metrics;
    private final AssistantSecurityAuditService audit;

    public AssistantAuthorizationService(UserRepository users,
                                         OwnerPropertyAccessService propertyAccess,
                                         AssistantToolRegistry registry,
                                         AssistantAuthorizationMetrics metrics,
                                         AssistantSecurityAuditService audit) {
        this.users = users;
        this.propertyAccess = propertyAccess;
        this.registry = registry;
        this.metrics = metrics;
        this.audit = audit;
    }

    public AssistantAuthorizationDecision evaluate(AssistantToolContextService.ContextRecord context, String toolName) {
        AssistantToolMetadata metadata = registry.metadata(toolName);
        if (metadata == null) return deny("UNKNOWN_TOOL", null, null);
        if (context == null || context.ownerId() == null || context.propertyId() == null) {
            return deny("UNAUTHENTICATED", null, metadata);
        }
        if (context.expiresAt() == null || context.expiresAt().isBefore(Instant.now())) {
            return deny("CONTEXT_EXPIRED", principalFor(null, context), metadata);
        }
        final User user;
        try {
            user = users.findById(context.ownerId()).orElse(null);
        } catch (RuntimeException unavailable) {
            // A policy/data-store failure is never permission to continue.
            return deny("AUTHORIZATION_UNAVAILABLE", null, metadata);
        }
        if (user == null || user.getRole() == null) {
            return deny("UNAUTHENTICATED", principalFor(user, context), metadata);
        }
        AssistantPrincipalV1 principal = principalFor(user, context);
        // OwnerPropertyAccessService is deliberately called on every check;
        // this observes role/membership/entitlement revocation and prevents
        // stale assistant contexts from becoming authority.
        try {
            propertyAccess.getAuthorizedPropertyForOwner(context.ownerId(), context.propertyId());
        } catch (CustomException ex) {
            return deny("PROPERTY_NOT_ALLOWED", principal, metadata);
        } catch (RuntimeException unavailable) {
            return deny("AUTHORIZATION_UNAVAILABLE", principal, metadata);
        }
        if (!metadata.allowedPrincipalTypes().contains(principal.principalType())) {
            return deny("ROLE_NOT_ALLOWED", principal, metadata);
        }
        if (principal.principalType() != AssistantPrincipalType.OWNER
                && principal.principalType() != AssistantPrincipalType.VIP_OWNER) {
            return deny("ROLE_NOT_ALLOWED", principal, metadata);
        }
        metrics.check(metadata.capability().name(), "ALLOW");
        AssistantAuthorizationDecision decision = new AssistantAuthorizationDecision(AssistantAuthorizationDecision.Outcome.ALLOW, null, principal, metadata);
        audit.record(decision);
        return decision;
    }

    /** Return a non-secret identity projection for audit/harness callers. */
    public AssistantPrincipalV1 snapshot(AssistantToolContextService.ContextRecord context) {
        if (context == null) return AssistantPrincipalV1.from(null, null, null, null, Instant.now(), Instant.now());
        return principalFor(users.findById(context.ownerId()).orElse(null), context);
    }

    public AssistantAuthorizationDecision requireTool(AssistantToolContextService.ContextRecord context, String toolName) {
        registry.require(toolName);
        AssistantAuthorizationDecision decision = evaluate(context, toolName);
        if (!decision.allowed()) throw denial(decision.denialCategory());
        return decision;
    }

    /** Require current authorization plus the central confirmation rule. */
    public AssistantAuthorizationDecision requireConfirmedMutation(AssistantToolContextService.ContextRecord context,
                                                                    String toolName,
                                                                    Boolean confirmed) {
        AssistantAuthorizationDecision decision = requireTool(context, toolName);
        if (decision.tool().readOnly()) return decision;
        if (requiresConfirmation(decision.tool().capability())
                && !Boolean.TRUE.equals(confirmed)) {
            metrics.confirmationRequired();
            throw new CustomException("Explicit Owner confirmation is required", HttpStatus.UNPROCESSABLE_ENTITY,
                    "CONFIRMATION_REQUIRED");
        }
        metrics.confirmationSuccess();
        return decision;
    }

    /** Central high-risk check for device actions; Access/UNLOCK is never an assistant primitive. */
    public AssistantAuthorizationDecision requireDeviceAction(AssistantToolContextService.ContextRecord context,
                                                               String requestedAction,
                                                               Boolean confirmed) {
        if (requestedAction != null && "UNLOCK".equalsIgnoreCase(requestedAction.trim())) {
            metrics.blockedHighRisk();
            throw new CustomException("Door unlock requires the controlled Access flow", HttpStatus.FORBIDDEN,
                    "ACTION_BLOCKED_BY_SAFETY_POLICY");
        }
        return requireConfirmedMutation(context, "execute_device_action", confirmed);
    }

    public void recordCancellation() { metrics.confirmationCancelled(); }
    public void recordExpiration() { metrics.confirmationExpired(); }

    private boolean requiresConfirmation(AssistantCapability capability) {
        return capability == AssistantCapability.DEVICE_ACTION
                || capability == AssistantCapability.CREATE_SCHEDULE
                || capability == AssistantCapability.CREATE_SCENE
                || capability == AssistantCapability.MULTI_STEP_WORKFLOW;
    }

    private AssistantAuthorizationDecision deny(String category, AssistantPrincipalV1 principal, AssistantToolMetadata metadata) {
        String safe = category == null ? "DENIED" : category;
        if (metadata != null) metrics.check(metadata.capability().name(), "DENY");
        metrics.denial(safe);
        if ("ROLE_NOT_ALLOWED".equals(safe) || "PROPERTY_NOT_ALLOWED".equals(safe)) metrics.blockedHighRisk();
        AssistantAuthorizationDecision decision = new AssistantAuthorizationDecision(AssistantAuthorizationDecision.Outcome.DENY, safe, principal, metadata);
        audit.record(decision);
        return decision;
    }

    private CustomException denial(String category) {
        String safe = category == null ? "AUTHORIZATION_DENIED" : category;
        HttpStatus status = "UNAUTHENTICATED".equals(safe) || "CONTEXT_EXPIRED".equals(safe)
                ? HttpStatus.UNAUTHORIZED : HttpStatus.FORBIDDEN;
        return new CustomException("Assistant operation is not authorized", status, "ASSISTANT_" + safe);
    }

    private AssistantPrincipalV1 principalFor(User user, AssistantToolContextService.ContextRecord context) {
        Role role = user == null ? null : user.getRole();
        Instant issued = context == null || context.expiresAt() == null
                ? Instant.now() : context.expiresAt().minusSeconds(600);
        return AssistantPrincipalV1.from(role, context == null ? null : context.ownerId(),
                context == null ? null : context.propertyId(), context == null ? null : context.contextId(), issued,
                context == null ? null : context.expiresAt());
    }
}
