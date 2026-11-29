package com.casahost.backend.ml.data.service;

import com.casahost.backend.rules.event.TelemetryCommittedEvent;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/** Captures normalized telemetry only after the current-state transaction commits. */
@Component
@RequiredArgsConstructor
public class SensorTelemetryHistoryEventListener {
    private final SensorTelemetryHistoryService historyService;

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onCommitted(TelemetryCommittedEvent event) {
        historyService.append(event);
    }
}
