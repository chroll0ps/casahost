package com.casahost.backend.rules.listener;

import com.casahost.backend.rules.event.TelemetryCommittedEvent;
import com.casahost.backend.rules.service.TelemetryRuleEvaluator;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/** Enqueues committed telemetry without doing database or device work inline. */
@Slf4j
@Component
@RequiredArgsConstructor
public class TelemetryCommittedEventListener {

    private final TelemetryRuleEvaluator telemetryRuleEvaluator;
    @Qualifier("ruleEvaluationExecutor")
    private final ThreadPoolTaskExecutor ruleEvaluationExecutor;

    // No fallback execution: a Rule may only evaluate after the telemetry
    // transaction has committed successfully.
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onTelemetryCommitted(TelemetryCommittedEvent event) {
        if (event == null || event.deviceId() == null || event.propertyId() == null) {
            return;
        }
        try {
            ruleEvaluationExecutor.execute(() -> telemetryRuleEvaluator.evaluate(event));
        } catch (RuntimeException rejected) {
            // A later telemetry sample can still establish/evaluate the edge;
            // never block or fail the MQTT ingestion transaction here.
            log.warn("Rule evaluation queue rejected telemetry deviceId={} errorType={}",
                    event.deviceId(), rejected.getClass().getSimpleName());
        }
    }
}
