package com.casahost.backend.execution.listener;

import com.casahost.backend.execution.service.DeviceSseEmitterService;
import com.casahost.backend.rules.event.TelemetryCommittedEvent;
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
 * Preserves the existing TELEMETRY_UPDATED Owner event contract while moving
 * fanout out of the telemetry transaction and the Paho callback thread.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class TelemetryCommittedEventSseListener {

    private final DeviceSseEmitterService deviceSseEmitterService;
    @Qualifier("telemetryRealtimeEventExecutor")
    private final TaskExecutor telemetryRealtimeEventExecutor;

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onTelemetryCommitted(TelemetryCommittedEvent event) {
        if (event == null || event.deviceId() == null) {
            return;
        }
        try {
            telemetryRealtimeEventExecutor.execute(() -> emitOwnerEvent(event));
        } catch (RuntimeException rejected) {
            // Durable telemetry remains available through REST/latest-state;
            // realtime fanout must never make ingestion fail or block MQTT.
            log.debug("Telemetry SSE queue rejected deviceId={} errorType={}",
                    event.deviceId(), rejected.getClass().getSimpleName());
        }
    }

    private void emitOwnerEvent(TelemetryCommittedEvent event) {
        Map<String, Object> eventData = new LinkedHashMap<>();
        eventData.put("deviceId", event.deviceId());
        eventData.put("deviceKey", event.deviceKey());
        eventData.put("telemetry", event.telemetryJson());
        // The telemetry transaction already captures its ingestion timestamp.
        // Expose it additively so clients can discard delayed fanout frames
        // without issuing a REST read after every sensor update.
        eventData.put("ingestedAt", event.ingestedAt());
        try {
            deviceSseEmitterService.emitDeviceEvent(event.deviceId(), "TELEMETRY_UPDATED", eventData);
        } catch (RuntimeException failure) {
            log.debug("Telemetry SSE fanout failed deviceId={} errorType={}",
                    event.deviceId(), failure.getClass().getSimpleName());
        }
    }
}
