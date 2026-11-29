package com.casahost.backend.ai;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.stereotype.Component;

/** R15.6 bounded creation metrics; identifiers are never metric labels. */
@Component
public class AssistantCreationMetrics {
    private final MeterRegistry registry;
    public AssistantCreationMetrics(MeterRegistry registry) { this.registry = registry; }
    public void proposal(String kind, String outcome) { counter("assistant_" + kind + "_proposals_total", "outcome", outcome); }
    public void created(String kind, String outcome) { counter("assistant_" + kind + "_creations_total", "outcome", outcome); }
    public void failure(String kind, String reason) { counter("assistant_" + kind + "_creation_failures_total", "reason", reason); }
    public void clarification(String kind) { counter("assistant_creation_clarifications_total", "kind", kind); }
    public void replay(String kind) { counter("assistant_creation_idempotent_replays_total", "kind", kind); }
    private void counter(String name, String key, String value) {
        String safe = value == null ? "UNKNOWN" : value.replaceAll("[^A-Za-z0-9_.-]", "_");
        Counter.builder(name).tag(key, safe.substring(0, Math.min(64, safe.length()))).register(registry).increment();
    }
}
