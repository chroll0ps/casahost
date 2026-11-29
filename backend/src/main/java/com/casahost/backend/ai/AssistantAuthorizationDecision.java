package com.casahost.backend.ai;

/** Result of the central Spring assistant authorization gate. */
public record AssistantAuthorizationDecision(
        Outcome outcome,
        String denialCategory,
        AssistantPrincipalV1 principal,
        AssistantToolMetadata tool) {
    public enum Outcome { ALLOW, DENY, REQUIRE_ADDITIONAL_AUTHORIZATION }
    public boolean allowed() { return outcome == Outcome.ALLOW; }
}
