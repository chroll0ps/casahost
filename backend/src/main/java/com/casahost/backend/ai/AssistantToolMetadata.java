package com.casahost.backend.ai;

import java.util.Set;

/** Explicit policy metadata required for every assistant tool. */
public record AssistantToolMetadata(
        String toolName,
        boolean readOnly,
        AssistantCapability capability,
        String riskCategory,
        boolean confirmationRequired,
        Set<AssistantPrincipalType> allowedPrincipalTypes,
        String resourceType) {
    public AssistantToolMetadata {
        allowedPrincipalTypes = allowedPrincipalTypes == null ? Set.of() : Set.copyOf(allowedPrincipalTypes);
    }
}
