package com.casahost.backend.ai;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.stereotype.Component;

/** Bounded runtime-state metrics; identifiers are never labels. */
@Component
public class AssistantRuntimeMetrics {
    private final MeterRegistry registry;
    public AssistantRuntimeMetrics(MeterRegistry registry) { this.registry = registry; }
    public void stored(String kind) { counter("assistant_durable_state_stored_total", "kind", kind); }
    public void loaded(String kind) { counter("assistant_durable_state_loaded_total", "kind", kind); }
    public void replay(String kind) { counter("assistant_durable_idempotency_replays_total", "kind", kind); }
    public void recovery(String outcome) { counter("assistant_workflow_recovery_total", "outcome", outcome); }
    public void staleTurn() { Counter.builder("assistant_stale_conversation_versions_total").register(registry).increment(); }
    public void cleaned() { Counter.builder("assistant_runtime_cleanup_removed_total").register(registry).increment(); }
    private void counter(String name, String key, String value) { Counter.builder(name).tag(key, safe(value)).register(registry).increment(); }
    private String safe(String value) { return value == null ? "UNKNOWN" : value.replaceAll("[^A-Za-z0-9_.-]", "_").substring(0, Math.min(48, value.length())); }
}
