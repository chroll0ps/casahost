package com.casahost.backend.ai;

import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

/** Immutable binding for explicit confirmation; a generic "yes" cannot be replayed. */
public record AssistantConfirmationBindingV2(
        Long principalReference,
        Long propertyId,
        UUID contextId,
        UUID conversationId,
        UUID proposalOrWorkflowId,
        String resourceFingerprint,
        String parametersFingerprint,
        String planVersion,
        Instant expiresAt) {

    public boolean matches(Long principal, Long property, UUID context, UUID conversation,
                           UUID proposal, String resource, String parameters, String version, Instant now) {
        return now != null && expiresAt != null && now.isBefore(expiresAt)
                && Objects.equals(principalReference, principal)
                && Objects.equals(propertyId, property)
                && Objects.equals(contextId, context)
                && Objects.equals(conversationId, conversation)
                && Objects.equals(proposalOrWorkflowId, proposal)
                && Objects.equals(resourceFingerprint, resource)
                && Objects.equals(parametersFingerprint, parameters)
                && Objects.equals(planVersion, version);
    }
}
