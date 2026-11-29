package com.casahost.backend.ai;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import org.springframework.stereotype.Component;

/** Bounded operator metrics; no owner/property/device/conversation labels. */
@Component
public class AssistantToolMetrics {
    private final MeterRegistry registry;

    public AssistantToolMetrics(MeterRegistry registry) { this.registry = registry; }

    public Timer.Sample start() { return Timer.start(registry); }
    public void finish(Timer.Sample sample, String tool, String outcome) {
        sample.stop(Timer.builder("assistant_tool_latency_seconds")
                .description("Assistant read-tool latency")
                .tag("tool_name", bounded(tool)).tag("outcome", bounded(outcome))
                .publishPercentiles(0.5, 0.95).register(registry));
    }
    public void call(String tool, String outcome) {
        Counter.builder("assistant_tool_calls_total").tag("tool_name", bounded(tool)).tag("outcome", bounded(outcome)).register(registry).increment();
    }
    public void failure(String tool, String outcome) {
        Counter.builder("assistant_tool_failures_total").tag("tool_name", bounded(tool)).tag("outcome", bounded(outcome)).register(registry).increment();
    }
    public void ambiguity(String tool) { Counter.builder("assistant_tool_ambiguity_total").tag("tool_name", bounded(tool)).register(registry).increment(); }
    public void notFound(String tool) { Counter.builder("assistant_tool_not_found_total").tag("tool_name", bounded(tool)).register(registry).increment(); }
    public void expired() { Counter.builder("assistant_context_expired_total").register(registry).increment(); }
    private String bounded(String value) {
        if (value == null) return "UNKNOWN";
        String safe = value.replaceAll("[^A-Za-z0-9_.-]", "_");
        return safe.substring(0, Math.min(64, safe.length()));
    }
}
