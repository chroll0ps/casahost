package com.casahost.backend.ai;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.stereotype.Component;

/** Bounded authorization telemetry; no account/property/resource labels. */
@Component
public class AssistantAuthorizationMetrics {
    private final MeterRegistry registry;
    public AssistantAuthorizationMetrics(MeterRegistry registry) { this.registry = registry; }

    public void check(String capability, String outcome) {
        Counter.builder("assistant_authorization_checks_total")
                .tag("capability", bounded(capability)).tag("outcome", bounded(outcome))
                .register(registry).increment();
    }
    public void denial(String category) {
        Counter.builder("assistant_authorization_denials_total")
                .tag("category", bounded(category)).register(registry).increment();
    }
    public void confirmationRequired() { Counter.builder("assistant_confirmations_required_total").register(registry).increment(); }
    public void confirmationSuccess() { Counter.builder("assistant_confirmations_success_total").register(registry).increment(); }
    public void confirmationCancelled() { Counter.builder("assistant_confirmations_cancelled_total").register(registry).increment(); }
    public void confirmationExpired() { Counter.builder("assistant_confirmations_expired_total").register(registry).increment(); }
    public void blockedHighRisk() { Counter.builder("assistant_blocked_high_risk_actions_total").register(registry).increment(); }
    public void roleSpoofAttempt() { Counter.builder("assistant_role_spoof_attempts_total").register(registry).increment(); }
    private String bounded(String value) {
        if (value == null || value.isBlank()) return "UNKNOWN";
        String safe = value.replaceAll("[^A-Za-z0-9_.-]", "_");
        return safe.substring(0, Math.min(48, safe.length()));
    }
}
