package com.casahost.backend.ai;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.time.Instant;

/** Bounded security audit event; it intentionally omits IDs, prompts and secrets. */
@Component
public class AssistantSecurityAuditService {
    private static final Logger LOG = LoggerFactory.getLogger(AssistantSecurityAuditService.class);

    public void record(AssistantAuthorizationDecision decision) {
        if (decision == null) return;
        String principal = decision.principal() == null ? "UNKNOWN" : decision.principal().principalType().name();
        String capability = decision.tool() == null || decision.tool().capability() == null
                ? "UNKNOWN" : decision.tool().capability().name();
        LOG.info("assistant_authorization principal={} capability={} outcome={} denial_category={} policy_version={} occurred_at={}",
                bounded(principal), bounded(capability), decision.outcome(), bounded(decision.denialCategory()),
                AssistantAuthorizationService.POLICY_VERSION, Instant.now());
    }

    private String bounded(String value) {
        if (value == null || value.isBlank()) return "NONE";
        String safe = value.replaceAll("[^A-Za-z0-9_.-]", "_");
        return safe.substring(0, Math.min(48, safe.length()));
    }
}
