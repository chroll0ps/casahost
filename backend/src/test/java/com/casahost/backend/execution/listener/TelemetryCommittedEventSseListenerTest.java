package com.casahost.backend.execution.listener;

import com.casahost.backend.execution.service.DeviceSseEmitterService;
import com.casahost.backend.rules.event.TelemetryCommittedEvent;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.core.task.TaskExecutor;

import java.time.Instant;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;

@ExtendWith(MockitoExtension.class)
class TelemetryCommittedEventSseListenerTest {

    @Mock private DeviceSseEmitterService deviceSseEmitterService;
    @Mock private TaskExecutor executor;

    @Test
    void ownerTelemetryEventIncludesTheCommittedIngestionTimestamp() {
        TelemetryCommittedEventSseListener listener = new TelemetryCommittedEventSseListener(
                deviceSseEmitterService, executor);
        Instant ingestedAt = Instant.parse("2026-10-05T11:23:45.123456Z");
        TelemetryCommittedEvent event = new TelemetryCommittedEvent(
                4L, 11L, "dev-temperature", "{\"temperature\":23.5}", ingestedAt);

        ArgumentCaptor<Runnable> task = ArgumentCaptor.forClass(Runnable.class);
        listener.onTelemetryCommitted(event);
        verify(executor).execute(task.capture());

        task.getValue().run();

        ArgumentCaptor<Object> payload = ArgumentCaptor.forClass(Object.class);
        verify(deviceSseEmitterService).emitDeviceEvent(eq(11L), eq("TELEMETRY_UPDATED"), payload.capture());
        @SuppressWarnings("unchecked")
        Map<String, Object> data = (Map<String, Object>) payload.getValue();
        assertEquals(ingestedAt, data.get("ingestedAt"));
        assertEquals(event.telemetryJson(), data.get("telemetry"));
    }
}
