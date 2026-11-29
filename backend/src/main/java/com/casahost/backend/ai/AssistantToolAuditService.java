package com.casahost.backend.ai;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.UUID;

/**
 * Safe operator audit for tool calls.  It records only bounded metadata; no
 * prompts, payloads, owner IDs, credentials or device identifiers are logged.
 */
@Component
public class AssistantToolAuditService {
    private static final Logger LOG = LoggerFactory.getLogger(AssistantToolAuditService.class);

    public void record(String tool, UUID contextId, String outcome) {
        String safeTool = bounded(tool);
        String safeOutcome = bounded(outcome);
        LOG.info("assistant_tool_call tool={} outcome={} context_present={} occurred_at={}",
                safeTool, safeOutcome, contextId != null, Instant.now());
    }

    private String bounded(String value) {
        if (value == null) return "UNKNOWN";
        String safe = value.replaceAll("[^A-Za-z0-9_.-]", "_");
        return safe.substring(0, Math.min(64, safe.length()));
    }
}
