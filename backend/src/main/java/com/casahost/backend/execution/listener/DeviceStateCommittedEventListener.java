package com.casahost.backend.execution.listener;

import com.casahost.backend.execution.event.DeviceStateCommittedEvent;
import com.casahost.backend.execution.service.DeviceSseEmitterService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.task.TaskExecutor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Delivers committed device state to Owners only after the database commit.
 * Internal Rule evaluation is a separate listener so browser fanout remains
 * an independent realtime concern and never becomes the automation bus.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class DeviceStateCommittedEventListener {

    private final DeviceSseEmitterService deviceSseEmitterService;
    @Qualifier("deviceStateRealtimeEventExecutor")
    private final TaskExecutor deviceStateRealtimeEventExecutor;

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onDeviceStateCommitted(DeviceStateCommittedEvent event) {
        if (event == null) {
            return;
        }
        try {
            deviceStateRealtimeEventExecutor.execute(() -> emitOwnerEvent(event));
        } catch (RuntimeException rejected) {
            // The state is already durable. A saturated realtime queue must
            // not affect the MQTT callback or the committed transaction.
            log.warn("Committed device state SSE queue rejected deviceId={} revision={} errorType={}",
                    event.deviceId(), event.stateRevision(), rejected.getClass().getSimpleName());
        }
    }

    private void emitOwnerEvent(DeviceStateCommittedEvent event) {
        Map<String, Object> eventData = new LinkedHashMap<>();
        eventData.put("deviceId", event.deviceId());
        eventData.put("deviceKey", event.deviceKey());
        // Preserve the existing Owner contract: state remains the raw STATE
        // envelope string. New metadata is additive and optional to clients.
        eventData.put("state", event.rawStatePayload());
        eventData.put("stateRevision", event.stateRevision());
        eventData.put("stateChanged", event.stateChanged());
        eventData.put("stateReason", event.stateReason().name());
        try {
            deviceSseEmitterService.emitDeviceEvent(event.deviceId(), "DEVICE_STATE_CHANGED", eventData);
        } catch (RuntimeException failure) {
            log.debug("Committed device state SSE fanout failed deviceId={} revision={}",
                    event.deviceId(), event.stateRevision(), failure);
        }
    }
}
