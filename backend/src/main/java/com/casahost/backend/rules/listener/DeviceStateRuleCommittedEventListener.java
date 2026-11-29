package com.casahost.backend.rules.listener;

import com.casahost.backend.execution.event.DeviceStateCommittedEvent;
import com.casahost.backend.rules.service.DeviceStateRuleEvaluator;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/**
 * Schedules device-state Rule evaluation only after the operational-state
 * transaction has committed.  Owner SSE is handled by its existing listener;
 * this is an independent internal consumer of the typed event.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class DeviceStateRuleCommittedEventListener {

    private final DeviceStateRuleEvaluator deviceStateRuleEvaluator;
    @Qualifier("ruleEvaluationExecutor")
    private final ThreadPoolTaskExecutor ruleEvaluationExecutor;

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onDeviceStateCommitted(DeviceStateCommittedEvent event) {
        if (event == null || event.propertyId() == null || event.deviceId() == null) return;
        try {
            ruleEvaluationExecutor.execute(() -> deviceStateRuleEvaluator.evaluate(event));
        } catch (RuntimeException rejected) {
            // The committed state remains authoritative even if a saturated
            // bounded queue drops this asynchronous evaluation.  A later
            // state revision can safely re-establish the runtime baseline.
            log.warn("Device-state Rule evaluation queue rejected deviceId={} revision={} errorType={}",
                    event.deviceId(), event.stateRevision(), rejected.getClass().getSimpleName());
        }
    }
}
