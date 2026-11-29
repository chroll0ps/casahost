package com.casahost.backend.ml.data.service;

import com.casahost.backend.execution.event.DeviceStateCommittedEvent;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/** Keeps ML history off the operational state transaction and MQTT callback. */
@Component
@RequiredArgsConstructor
public class DeviceStateHistoryEventListener {
    private final DeviceStateHistoryService historyService;

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onCommitted(DeviceStateCommittedEvent event) {
        historyService.append(event);
    }
}
