package com.casahost.backend.scenes.service;

import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.execution.entity.DeviceCommand;
import com.casahost.backend.execution.service.DeviceSseEmitterService;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.scenes.dto.SceneExecutionChangedEvent;
import com.casahost.backend.scenes.entity.Scene;
import com.casahost.backend.scenes.entity.SceneExecution;
import com.casahost.backend.scenes.entity.SceneExecutionAction;
import com.casahost.backend.scenes.repository.SceneExecutionActionRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.core.task.TaskExecutor;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class SceneRealtimeEventServiceTest {

    @Mock SceneExecutionActionRepository actionRepository;
    @Mock DeviceSseEmitterService emitterService;
    @Mock TaskExecutor executor;

    @AfterEach
    void clearTransactionSynchronization() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void snapshotsCommittedStateAndFansOutOnlyAfterCommit() {
        SceneExecution execution = execution("RUNNING");
        ControllableDevice device = ControllableDevice.builder().id(41L).deviceKey("dev-light")
                .displayName("Bedroom Light").deviceType(DeviceType.LIGHT).build();
        SceneExecutionAction first = SceneExecutionAction.builder().id(101L).sceneExecution(execution)
                .controllableDevice(device).deviceDisplayName("Bedroom Light").capabilityCode("TURN_ON")
                .executionOrder(1).status("RUNNING").deviceCommand(DeviceCommand.builder().requestId("cmd-1").build())
                .build();
        SceneExecutionAction second = SceneExecutionAction.builder().id(102L).sceneExecution(execution)
                .controllableDevice(device).deviceDisplayName("Bedroom Light").capabilityCode("TURN_OFF")
                .executionOrder(2).status("PENDING").build();
        when(actionRepository.findBySceneExecutionIdOrderByExecutionOrderAsc(900L)).thenReturn(List.of(second, first));

        TransactionSynchronizationManager.initSynchronization();
        service().emitAfterCommit(execution);

        verifyNoInteractions(emitterService, executor);
        TransactionSynchronization synchronization = TransactionSynchronizationManager.getSynchronizations().get(0);
        synchronization.afterCommit();

        ArgumentCaptor<Runnable> task = ArgumentCaptor.forClass(Runnable.class);
        verify(executor).execute(task.capture());
        task.getValue().run();

        ArgumentCaptor<SceneExecutionChangedEvent> event = ArgumentCaptor.forClass(SceneExecutionChangedEvent.class);
        verify(emitterService).emitSceneEvent(eq(77L), eq("SCENE_EXECUTION_CHANGED"), event.capture());
        SceneExecutionChangedEvent value = event.getValue();
        assertThat(value.getExecutionId()).isEqualTo(900L);
        assertThat(value.getStatus()).isEqualTo("RUNNING");
        assertThat(value.getTotalActions()).isEqualTo(2);
        assertThat(value.getCompletedActions()).isZero();
        assertThat(value.getFailedActions()).isZero();
        assertThat(value.getCurrentAction().getExecutionActionId()).isEqualTo(101L);
        assertThat(value.getCurrentAction().getRequestId()).isEqualTo("cmd-1");
    }

    @Test
    void realtimePreparationOrFanoutFailureNeverEscapesToCaller() {
        SceneExecution execution = execution("SUCCESS");
        when(actionRepository.findBySceneExecutionIdOrderByExecutionOrderAsc(900L))
                .thenThrow(new IllegalStateException("database unavailable"));

        service().emitAfterCommit(execution);

        verifyNoInteractions(emitterService, executor);
    }

    @Test
    void emittedCountersTreatTerminalFailuresAsCompletedAndExcludeSkipped() {
        SceneExecution execution = execution("PARTIAL_FAILURE");
        ControllableDevice device = ControllableDevice.builder().id(41L).deviceKey("dev-light")
                .displayName("Bedroom Light").deviceType(DeviceType.LIGHT).build();
        SceneExecutionAction success = action(execution, device, 101L, 1, "SUCCESS");
        SceneExecutionAction rejected = action(execution, device, 102L, 2, "REJECTED");
        SceneExecutionAction timeout = action(execution, device, 103L, 3, "TIMEOUT");
        SceneExecutionAction skipped = action(execution, device, 104L, 4, "SKIPPED");
        SceneExecutionAction pending = action(execution, device, 105L, 5, "PENDING");
        when(actionRepository.findBySceneExecutionIdOrderByExecutionOrderAsc(900L))
                .thenReturn(List.of(pending, skipped, timeout, rejected, success));

        service().emitAfterCommit(execution);
        ArgumentCaptor<Runnable> task = ArgumentCaptor.forClass(Runnable.class);
        verify(executor).execute(task.capture());
        task.getValue().run();

        ArgumentCaptor<SceneExecutionChangedEvent> event = ArgumentCaptor.forClass(SceneExecutionChangedEvent.class);
        verify(emitterService).emitSceneEvent(eq(77L), eq("SCENE_EXECUTION_CHANGED"), event.capture());
        SceneExecutionChangedEvent value = event.getValue();
        assertThat(value.getTotalActions()).isEqualTo(5);
        assertThat(value.getCompletedActions()).isEqualTo(3);
        assertThat(value.getFailedActions()).isEqualTo(2);
        assertThat(value.getCurrentAction().getExecutionActionId()).isEqualTo(103L);
        assertThat(value.getCurrentAction().getStatus()).isEqualTo("TIMEOUT");
    }

    @Test
    void rejectedRealtimeTaskDoesNotPropagateAfterCommit() {
        SceneExecution execution = execution("SUCCESS");
        when(actionRepository.findBySceneExecutionIdOrderByExecutionOrderAsc(900L)).thenReturn(List.of());
        doThrow(new IllegalStateException("queue full")).when(executor).execute(any(Runnable.class));

        service().emitAfterCommit(execution);

        verify(executor).execute(any(Runnable.class));
        verifyNoInteractions(emitterService);
    }

    private SceneRealtimeEventService service() {
        return new SceneRealtimeEventService(actionRepository, emitterService, executor);
    }

    private SceneExecution execution(String status) {
        Property property = Property.builder().id(77L).tenantId("tenant-1").name("Villa").build();
        Scene scene = Scene.builder().id(31L).property(property).name("Good Night").build();
        return SceneExecution.builder().id(900L).scene(scene).property(property)
                .requestedBy(com.casahost.backend.users.entity.User.builder().id(11L).build())
                .status(status).build();
    }

    private SceneExecutionAction action(SceneExecution execution, ControllableDevice device,
                                        Long id, int order, String status) {
        return SceneExecutionAction.builder().id(id).sceneExecution(execution)
                .controllableDevice(device).deviceDisplayName("Bedroom Light").deviceKey("dev-light")
                .capabilityCode("TURN_ON").executionOrder(order).status(status).build();
    }
}
