package com.casahost.backend.ai;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.stereotype.Component;

/** Bounded, owner-independent metrics for the R15.5 action lifecycle. */
@Component
public class AssistantActionMetrics {
    private final MeterRegistry registry;
    public AssistantActionMetrics(MeterRegistry registry) { this.registry = registry; }
    public void proposal(String action, String outcome) { counter("assistant_device_action_proposals_total", "action", safe(action), "outcome", safe(outcome)); }
    public void confirmation(String outcome) { counter("assistant_device_action_confirmations_total", "outcome", safe(outcome)); }
    public void cancellation() { Counter.builder("assistant_device_action_cancellations_total").register(registry).increment(); }
    public void execution(String outcome) { counter("assistant_device_action_executions_total", "result", safe(outcome)); }
    public void failure(String outcome) { counter("assistant_device_action_failures_total", "result", safe(outcome)); }
    public void blocked(String reason) { counter("assistant_device_action_blocked_total", "reason", safe(reason)); }
    public void replay() { Counter.builder("assistant_device_action_idempotent_replays_total").register(registry).increment(); }
    private void counter(String name, String k1, String v1, String k2, String v2) { Counter.builder(name).tag(k1, v1).tag(k2, v2).register(registry).increment(); }
    private void counter(String name, String k1, String v1) { Counter.builder(name).tag(k1, v1).register(registry).increment(); }
    private String safe(String value) { return value == null ? "UNKNOWN" : value.replaceAll("[^A-Za-z0-9_.-]", "_").substring(0, Math.min(64, value.length())); }
}
