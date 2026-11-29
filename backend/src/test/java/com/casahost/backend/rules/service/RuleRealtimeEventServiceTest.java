package com.casahost.backend.rules.service;

import com.casahost.backend.execution.service.DeviceSseEmitterService;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.rules.entity.Rule;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.core.task.TaskExecutor;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class RuleRealtimeEventServiceTest {

    private final DeviceSseEmitterService emitter = mock(DeviceSseEmitterService.class);
    private final TaskExecutor executor = mock(TaskExecutor.class);
    private final RuleRealtimeEventService service = new RuleRealtimeEventService(emitter, executor, new ObjectMapper());

    @AfterEach
    void cleanup() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void ruleChangeIsDeferredUntilCommitAndSentThroughPropertyScopedEmitter() {
        Property property = Property.builder().id(4L).build();
        Rule rule = Rule.builder().id(7L).property(property).name("Warm home").enabled(true).version(2L).build();
        TransactionSynchronizationManager.initSynchronization();

        service.emitRuleAfterCommit(rule);
        verify(executor, never()).execute(any(Runnable.class));

        TransactionSynchronizationManager.getSynchronizations().forEach(sync -> sync.afterCommit());
        verify(executor).execute(any(Runnable.class));
        ArgumentCaptor<Runnable> task = ArgumentCaptor.forClass(Runnable.class);
        verify(executor).execute(task.capture());
        clearInvocations(emitter);
        task.getValue().run();

        ArgumentCaptor<Object> payload = ArgumentCaptor.forClass(Object.class);
        verify(emitter).emitSceneEvent(org.mockito.ArgumentMatchers.eq(4L),
                org.mockito.ArgumentMatchers.eq("RULE_CHANGED"), payload.capture());
        assertEquals(7L, ((com.casahost.backend.rules.dto.RuleChangedEvent) payload.getValue()).getRuleId());
    }

    @Test
    void rollbackDoesNotFanOutRuleChange() {
        Property property = Property.builder().id(4L).build();
        Rule rule = Rule.builder().id(7L).property(property).name("Warm home").enabled(false).version(3L).build();
        TransactionSynchronizationManager.initSynchronization();

        service.emitRuleAfterCommit(rule);
        // A transaction rollback never invokes afterCommit.
        TransactionSynchronizationManager.getSynchronizations().forEach(sync -> sync.afterCompletion(
                org.springframework.transaction.support.TransactionSynchronization.STATUS_ROLLED_BACK));

        verify(executor, never()).execute(any(Runnable.class));
        verify(emitter, never()).emitSceneEvent(any(), any(), any());
    }
}
