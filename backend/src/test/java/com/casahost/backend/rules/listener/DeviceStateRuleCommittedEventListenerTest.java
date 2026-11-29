package com.casahost.backend.rules.listener;

import com.casahost.backend.execution.event.DeviceStateCommittedEvent;
import com.casahost.backend.execution.event.DeviceStateProvenance;
import com.casahost.backend.execution.event.DeviceStateReason;
import com.casahost.backend.rules.service.DeviceStateRuleEvaluator;
import org.junit.jupiter.api.Test;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.time.Instant;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

class DeviceStateRuleCommittedEventListenerTest {

    @Test
    void queuesEvaluationOnBoundedRuleExecutor() {
        DeviceStateRuleEvaluator evaluator = mock(DeviceStateRuleEvaluator.class);
        ThreadPoolTaskExecutor executor = mock(ThreadPoolTaskExecutor.class);
        DeviceStateRuleCommittedEventListener listener =
                new DeviceStateRuleCommittedEventListener(evaluator, executor);

        DeviceStateCommittedEvent event = new DeviceStateCommittedEvent(4L, 2L, 11L, "light-11", null, "ctrl",
                "{\"power\":\"OFF\"}", "{\"power\":\"ON\"}", 1L, true,
                "{\"state\":{\"power\":\"ON\"}}", Instant.now(),
                DeviceStateProvenance.uncorrelated(), DeviceStateReason.EXTERNAL);

        listener.onDeviceStateCommitted(event);

        verify(executor).execute(any(Runnable.class));
    }
}
