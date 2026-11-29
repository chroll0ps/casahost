package com.casahost.backend.execution.listener;

import com.casahost.backend.execution.event.DeviceStateCommittedEvent;
import com.casahost.backend.execution.service.DeviceSseEmitterService;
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
class DeviceStateCommittedEventListenerTest {

    @Mock private DeviceSseEmitterService deviceSseEmitterService;
    @Mock private TaskExecutor executor;

    @Test
    void ownerEventIsQueuedAndContainsCommittedRevision() {
        DeviceStateCommittedEventListener listener = new DeviceStateCommittedEventListener(
                deviceSseEmitterService, executor);
        DeviceStateCommittedEvent event = new DeviceStateCommittedEvent(
                4L, 2L, 11L, "dev-light", 7L, "ctrl-kitchen",
                "{\"power\":\"OFF\"}", "{\"power\":\"ON\"}", 13L, true,
                "{\"state\":{\"power\":\"ON\"}}", Instant.now());

        ArgumentCaptor<Runnable> task = ArgumentCaptor.forClass(Runnable.class);
        listener.onDeviceStateCommitted(event);
        verify(executor).execute(task.capture());

        task.getValue().run();

        ArgumentCaptor<Object> payload = ArgumentCaptor.forClass(Object.class);
        verify(deviceSseEmitterService).emitDeviceEvent(eq(11L), eq("DEVICE_STATE_CHANGED"), payload.capture());
        @SuppressWarnings("unchecked")
        Map<String, Object> data = (Map<String, Object>) payload.getValue();
        assertEquals(13L, data.get("stateRevision"));
        assertEquals(true, data.get("stateChanged"));
        assertEquals("UNKNOWN", data.get("stateReason"));
        assertEquals(event.rawStatePayload(), data.get("state"));
    }
}
