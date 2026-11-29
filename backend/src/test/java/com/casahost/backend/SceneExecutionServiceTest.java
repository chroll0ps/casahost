package com.casahost.backend;

import com.casahost.backend.devices.dto.OwnerDeviceResponse;
import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.ControllerNode;
import com.casahost.backend.devices.entity.ControllerStatus;
import com.casahost.backend.devices.entity.DeviceCapability;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.devices.entity.ValueType;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.ControllerNodeRepository;
import com.casahost.backend.devices.repository.DeviceCapabilityRepository;
import com.casahost.backend.execution.entity.CommandStatus;
import com.casahost.backend.execution.entity.ControllerAvailability;
import com.casahost.backend.execution.entity.ControllerOperationalState;
import com.casahost.backend.execution.entity.DeviceCommand;
import com.casahost.backend.execution.repository.ControllerOperationalStateRepository;
import com.casahost.backend.execution.repository.DeviceCommandRepository;
import com.casahost.backend.execution.repository.DeviceControllerBindingRepository;
import com.casahost.backend.execution.service.DeviceCommandCompletionService;
import com.casahost.backend.execution.service.DeviceExecutionService;
import com.casahost.backend.permissions.service.DeviceAuthorizationService;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.entity.PropertyStatus;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.scenes.dto.SceneExecutionResponse;
import com.casahost.backend.scenes.entity.Scene;
import com.casahost.backend.scenes.entity.SceneAction;
import com.casahost.backend.scenes.entity.SceneExecution;
import com.casahost.backend.scenes.entity.SceneExecutionAction;
import com.casahost.backend.scenes.repository.SceneActionRepository;
import com.casahost.backend.scenes.repository.SceneExecutionActionRepository;
import com.casahost.backend.scenes.repository.SceneExecutionRepository;
import com.casahost.backend.scenes.repository.SceneRepository;
import com.casahost.backend.scenes.service.SceneActionParameterValidationService;
import com.casahost.backend.scenes.service.SceneExecutionService;
import com.casahost.backend.scenes.service.SceneRealtimeEventService;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import com.casahost.backend.devices.service.DeviceCapabilityValidationService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.data.domain.PageImpl;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Instant;
import java.lang.reflect.Method;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class SceneExecutionServiceTest {

    @Test
    void sceneWorkerWaitsForOuterAssistantTransactionCommit() throws Exception {
        Method submit = SceneExecutionService.class.getDeclaredMethod("submit", Long.class);
        submit.setAccessible(true);
        TransactionSynchronizationManager.initSynchronization();
        TransactionSynchronizationManager.setActualTransactionActive(true);
        try {
            submit.invoke(service, 901L);
            verifyNoInteractions(sceneExecutionExecutor);
            for (var synchronization : TransactionSynchronizationManager.getSynchronizations()) {
                synchronization.afterCommit();
            }
            verify(sceneExecutionExecutor).execute(any(Runnable.class));
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
            TransactionSynchronizationManager.setActualTransactionActive(false);
        }
    }

    private static final Long OWNER_ID = 11L;
    private static final Long PROPERTY_ID = 21L;
    private static final Long SCENE_ID = 31L;
    private static final Long CONTROLLER_ID = 51L;

    @Mock SceneRepository sceneRepository;
    @Mock SceneActionRepository sceneActionRepository;
    @Mock SceneExecutionRepository sceneExecutionRepository;
    @Mock SceneExecutionActionRepository sceneExecutionActionRepository;
    @Mock ControllableDeviceRepository controllableDeviceRepository;
    @Mock DeviceCapabilityRepository deviceCapabilityRepository;
    @Mock ControllerNodeRepository controllerNodeRepository;
    @Mock ControllerOperationalStateRepository controllerOperationalStateRepository;
    @Mock DeviceControllerBindingRepository deviceControllerBindingRepository;
    @Mock DeviceCommandRepository deviceCommandRepository;
    @Mock UserRepository userRepository;
    @Mock DeviceExecutionService deviceExecutionService;
    @Mock DeviceCommandCompletionService deviceCommandCompletionService;
    @Mock DeviceAuthorizationService deviceAuthorizationService;
    @Mock DeviceCapabilityValidationService capabilityValidationService;
    @Mock SceneActionParameterValidationService parameterValidationService;
    @Mock OwnerPropertyAccessService ownerPropertyAccessService;
    @Mock SceneRealtimeEventService sceneRealtimeEventService;
    @Mock ThreadPoolTaskExecutor sceneExecutionExecutor;

    private final ObjectMapper objectMapper = new ObjectMapper();
    private SceneExecutionService service;
    private Property property;
    private User owner;
    private Scene scene;
    private ControllableDevice light;
    private ControllableDevice curtain;
    private ControllerNode controller;
    private ControllerOperationalState controllerState;
    private JsonNode emptyParameters;

    @BeforeEach
    void setUp() {
        service = new SceneExecutionService(sceneRepository, sceneActionRepository, sceneExecutionRepository,
                sceneExecutionActionRepository, controllableDeviceRepository, deviceCapabilityRepository,
                controllerNodeRepository, controllerOperationalStateRepository, deviceControllerBindingRepository,
                deviceCommandRepository, userRepository, deviceExecutionService, deviceCommandCompletionService,
                deviceAuthorizationService, capabilityValidationService, parameterValidationService,
                ownerPropertyAccessService, sceneRealtimeEventService, objectMapper, sceneExecutionExecutor,
                new DirectTransactionTemplate());

        property = Property.builder().id(PROPERTY_ID).tenantId("tenant-1").name("Villa").status(PropertyStatus.ACTIVE)
                .ownerId(OWNER_ID).build();
        owner = User.builder().id(OWNER_ID).email("owner@test").build();
        scene = Scene.builder().id(SCENE_ID).property(property).name("Good Night").createdBy(OWNER_ID).active(true)
                .build();
        controller = ControllerNode.builder().id(CONTROLLER_ID).controllerKey("ctrl-1").name("Controller")
                .propertyId(PROPERTY_ID).status(ControllerStatus.ACTIVE).configurationVersion(8L).build();
        controllerState = ControllerOperationalState.builder().controllerNodeId(CONTROLLER_ID)
                .availabilityStatus(ControllerAvailability.ONLINE).lastSeenAt(Instant.now())
                .appliedConfigurationVersion(8L).build();
        light = device(41L, "dev-light", "Bedroom Light", DeviceType.LIGHT);
        curtain = device(42L, "dev-curtain", "Bedroom Curtain", DeviceType.CURTAIN);
        emptyParameters = objectMapper.createObjectNode();
    }

    @Test
    void preflightCreatesImmutableSnapshotAndQueuesOnlyAfterCommit() {
        SceneAction lightAction = action(71L, light, CapabilityCode.TURN_OFF, 2);
        SceneAction curtainAction = action(72L, curtain, CapabilityCode.CLOSE, 1);
        List<SceneAction> actions = List.of(lightAction, curtainAction);
        List<SceneExecutionAction> snapshots = List.of(snapshot(201L, lightAction), snapshot(202L, curtainAction));
        preparePreflight(actions, lightAction, curtainAction);
        when(sceneExecutionRepository.saveAndFlush(any(SceneExecution.class))).thenAnswer(invocation -> {
            SceneExecution execution = invocation.getArgument(0);
            execution.setId(101L);
            snapshots.forEach(snapshot -> snapshot.setSceneExecution(execution));
            return execution;
        });
        when(sceneExecutionActionRepository.findBySceneExecutionIdOrderByExecutionOrderAsc(101L)).thenReturn(snapshots);

        AtomicReference<Runnable> queued = new AtomicReference<>();
        doAnswer(invocation -> {
            queued.set(invocation.getArgument(0));
            return null;
        }).when(sceneExecutionExecutor).execute(any(Runnable.class));

        SceneExecutionResponse response = service.execute(OWNER_ID, SCENE_ID, "good-night-1");

        assertThat(response.getExecutionId()).isEqualTo(101L);
        assertThat(response.getRequestedByUserId()).isEqualTo(OWNER_ID);
        assertThat(response.getStatus()).isEqualTo("PENDING");
        assertThat(response.getTotalActions()).isEqualTo(2);
        assertThat(queued).isNotNull();
        verify(sceneExecutionRepository).saveAndFlush(any(SceneExecution.class));
        verifyNoInteractions(deviceExecutionService, deviceCommandRepository);
    }

    @Test
    void duplicateIdempotencyKeyReturnsExistingExecutionWithoutQueueingAnotherRun() {
        SceneExecution existing = SceneExecution.builder().id(101L).scene(scene).property(property).requestedBy(owner)
                .idempotencyKey("same-key").status("RUNNING").build();
        SceneExecutionAction existingAction = snapshot(201L,
                action(71L, light, CapabilityCode.TURN_OFF, 1));
        when(sceneRepository.findActiveById(SCENE_ID)).thenReturn(Optional.of(scene));
        when(ownerPropertyAccessService.getAuthorizedPropertyForOwner(OWNER_ID, PROPERTY_ID)).thenReturn(property);
        when(sceneExecutionRepository.findBySceneAndRequesterAndIdempotencyKey(SCENE_ID, OWNER_ID, "same-key"))
                .thenReturn(Optional.of(existing));
        when(sceneExecutionActionRepository.findBySceneExecutionIdOrderByExecutionOrderAsc(101L))
                .thenReturn(List.of(existingAction));

        SceneExecutionResponse response = service.execute(OWNER_ID, SCENE_ID, " same-key ");

        assertThat(response.getExecutionId()).isEqualTo(101L);
        assertThat(response.getStatus()).isEqualTo("RUNNING");
        verify(sceneExecutionRepository, never()).saveAndFlush(any(SceneExecution.class));
        verify(sceneExecutionExecutor, never()).execute(any(Runnable.class));
        verifyNoInteractions(userRepository, deviceExecutionService, deviceCommandRepository);
    }

    @Test
    void missingIdempotencyKeyIsRejectedBeforeAnyRepositoryOrCommandSideEffect() {
        assertThatThrownBy(() -> service.execute(OWNER_ID, SCENE_ID, "  "))
                .isInstanceOf(com.casahost.backend.common.exception.CustomException.class)
                .hasMessage("Idempotency-Key header is required");
        verifyNoInteractions(sceneRepository, sceneExecutionRepository, sceneExecutionExecutor,
                deviceExecutionService, deviceCommandRepository);
    }

    @Test
    void inactiveSceneCannotBeExecuted() {
        scene.setActive(false);
        when(sceneRepository.findActiveById(SCENE_ID)).thenReturn(Optional.of(scene));

        assertThatThrownBy(() -> service.execute(OWNER_ID, SCENE_ID, "inactive-1"))
                .isInstanceOf(com.casahost.backend.common.exception.CustomException.class)
                .hasMessage("Scene not found");
        verify(sceneExecutionRepository, never()).saveAndFlush(any(SceneExecution.class));
        verify(sceneExecutionExecutor, never()).execute(any(Runnable.class));
    }

    @Test
    void ownerWithoutPropertyAccessIsRejectedBeforeSnapshotOrCommandCreation() {
        when(sceneRepository.findActiveById(SCENE_ID)).thenReturn(Optional.of(scene));
        when(ownerPropertyAccessService.getAuthorizedPropertyForOwner(OWNER_ID, PROPERTY_ID))
                .thenThrow(new com.casahost.backend.common.exception.CustomException(
                        "Property not found", org.springframework.http.HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));

        assertThatThrownBy(() -> service.execute(OWNER_ID, SCENE_ID, "unauthorized-1"))
                .isInstanceOf(com.casahost.backend.common.exception.CustomException.class)
                .hasMessage("Scene not found");
        verify(sceneExecutionRepository, never()).saveAndFlush(any(SceneExecution.class));
        verify(sceneExecutionExecutor, never()).execute(any(Runnable.class));
        verifyNoInteractions(deviceExecutionService, deviceCommandRepository);
    }

    @Test
    void workerRunsActionsSequentiallyAndPersistsTerminalSuccessFromCompletionBridge() {
        SceneAction lightAction = action(71L, light, CapabilityCode.TURN_OFF, 1);
        SceneAction curtainAction = action(72L, curtain, CapabilityCode.CLOSE, 2);
        List<SceneExecutionAction> snapshots = List.of(snapshot(201L, lightAction), snapshot(202L, curtainAction));
        SceneExecution execution = SceneExecution.builder().id(101L).scene(scene).property(property).requestedBy(owner)
                .idempotencyKey("run-1").status("PENDING").build();
        preparePreflight(List.of(lightAction, curtainAction), lightAction, curtainAction);
        when(sceneExecutionRepository.saveAndFlush(any(SceneExecution.class))).thenReturn(execution);
        when(sceneExecutionActionRepository.findBySceneExecutionIdOrderByExecutionOrderAsc(101L)).thenReturn(snapshots);
        when(sceneExecutionRepository.findById(101L)).thenReturn(Optional.of(execution));
        when(sceneExecutionActionRepository.findById(201L)).thenReturn(Optional.of(snapshots.get(0)));
        when(sceneExecutionActionRepository.findById(202L)).thenReturn(Optional.of(snapshots.get(1)));

        DeviceCommand first = command(301L, "cmd-first", light.getId());
        DeviceCommand second = command(302L, "cmd-second", curtain.getId());
        when(deviceExecutionService.executeOwnerCommand(eq(OWNER_ID), eq(light.getId()),
                eq(CapabilityCode.TURN_OFF.name()), eq("{}"),
                any(SceneExecution.class)))
                .thenReturn(Map.of("requestId", first.getRequestId()));
        when(deviceExecutionService.executeOwnerCommand(eq(OWNER_ID), eq(curtain.getId()), eq(CapabilityCode.CLOSE.name()),
                eq("{}"),
                any(SceneExecution.class)))
                .thenReturn(Map.of("requestId", second.getRequestId()));
        when(deviceCommandRepository.findByRequestId(first.getRequestId())).thenReturn(Optional.of(first));
        when(deviceCommandRepository.findByRequestId(second.getRequestId())).thenReturn(Optional.of(second));
        when(deviceCommandCompletionService.awaitTerminalStatus(anyString(), any()))
                .thenReturn(CompletableFuture.completedFuture(CommandStatus.SUCCESS));

        AtomicReference<Runnable> queued = new AtomicReference<>();
        doAnswer(invocation -> {
            queued.set(invocation.getArgument(0));
            return null;
        }).when(sceneExecutionExecutor).execute(any(Runnable.class));

        service.execute(OWNER_ID, SCENE_ID, "run-1");
        queued.get().run();
        when(sceneExecutionActionRepository.findBySceneExecutionIdOrderByExecutionOrderAsc(101L)).thenReturn(snapshots);

        SceneExecutionResponse response = service.get(OWNER_ID, 101L);

        assertThat(response.getStatus()).isEqualTo("SUCCESS");
        assertThat(response.getCompletedActions()).isEqualTo(2);
        assertThat(response.getFailedActions()).isZero();
        assertThat(snapshots).allMatch(action -> "SUCCESS".equals(action.getStatus()));
        assertThat(snapshots.get(0).getDeviceCommand().getRequestId()).isEqualTo("cmd-first");
        assertThat(snapshots.get(1).getDeviceCommand().getRequestId()).isEqualTo("cmd-second");
        assertThat(first.getSceneExecution()).isSameAs(execution);
        assertThat(second.getSceneExecution()).isSameAs(execution);
        InOrder order = org.mockito.Mockito.inOrder(deviceExecutionService);
        order.verify(deviceExecutionService).executeOwnerCommand(eq(OWNER_ID), eq(light.getId()), eq("TURN_OFF"),
                eq("{}"), any(SceneExecution.class));
        order.verify(deviceExecutionService).executeOwnerCommand(eq(OWNER_ID), eq(curtain.getId()), eq("CLOSE"),
                eq("{}"), any(SceneExecution.class));
    }

    @Test
    void firstActionFailureStopsExecutionAndMarksRemainingActionsSkipped() {
        SceneAction lightAction = action(71L, light, CapabilityCode.TURN_OFF, 1);
        SceneAction curtainAction = action(72L, curtain, CapabilityCode.CLOSE, 2);
        List<SceneExecutionAction> snapshots = List.of(snapshot(201L, lightAction), snapshot(202L, curtainAction));
        SceneExecution execution = SceneExecution.builder().id(101L).scene(scene).property(property).requestedBy(owner)
                .idempotencyKey("fail-fast-1").status("PENDING").build();
        preparePreflight(List.of(lightAction, curtainAction), lightAction, curtainAction);
        when(sceneExecutionRepository.saveAndFlush(any(SceneExecution.class))).thenReturn(execution);
        when(sceneExecutionActionRepository.findBySceneExecutionIdOrderByExecutionOrderAsc(101L)).thenReturn(snapshots);
        when(sceneExecutionRepository.findById(101L)).thenReturn(Optional.of(execution));
        when(sceneExecutionActionRepository.findById(201L)).thenReturn(Optional.of(snapshots.get(0)));
        when(sceneExecutionActionRepository.findById(202L)).thenReturn(Optional.of(snapshots.get(1)));
        when(deviceExecutionService.executeOwnerCommand(eq(OWNER_ID), eq(light.getId()), eq("TURN_OFF"), eq("{}"),
                any(SceneExecution.class)))
                .thenThrow(new IllegalStateException("CONTROLLER_OFFLINE"));

        AtomicReference<Runnable> queued = new AtomicReference<>();
        doAnswer(invocation -> {
            queued.set(invocation.getArgument(0));
            return null;
        }).when(sceneExecutionExecutor).execute(any(Runnable.class));

        service.execute(OWNER_ID, SCENE_ID, "fail-fast-1");
        queued.get().run();

        SceneExecutionResponse response = service.get(OWNER_ID, 101L);

        assertThat(response.getStatus()).isEqualTo("FAILED");
        assertThat(response.getCompletedActions()).isEqualTo(1);
        assertThat(response.getFailedActions()).isEqualTo(1);
        assertThat(snapshots.get(0).getStatus()).isEqualTo("FAILED");
        assertThat(snapshots.get(1).getStatus()).isEqualTo("SKIPPED");
        verify(deviceExecutionService, never()).executeOwnerCommand(eq(OWNER_ID), eq(curtain.getId()), eq("CLOSE"),
                eq("{}"), any(SceneExecution.class));
    }

    @Test
    void historyListsOnlyAuthorizedPropertiesAndMapsActionCounters() {
        owner.setFirstName("Villa");
        owner.setLastName("Owner");
        SceneExecution execution = SceneExecution.builder().id(101L).scene(scene).property(property)
                .requestedBy(owner).status("SUCCESS").build();
        when(ownerPropertyAccessService.getAuthorizedPropertiesForOwner(OWNER_ID)).thenReturn(List.of(property));
        when(sceneExecutionRepository.findVisibleHistory(any(), any(), any(), any(), any()))
                .thenReturn(new PageImpl<>(List.of(execution)));
        when(sceneExecutionActionRepository.countBySceneExecutionIdIn(List.of(101L)))
                .thenReturn(List.<Object[]>of(new Object[] { 101L, 2L, 2L, 0L }));

        var page = service.list(OWNER_ID, PROPERTY_ID, SCENE_ID, "success", 0, 20);

        assertThat(page.getTotalElements()).isEqualTo(1);
        assertThat(page.getContent().get(0).getExecutionId()).isEqualTo(101L);
        assertThat(page.getContent().get(0).getRequestedByDisplayName()).isEqualTo("Villa Owner");
        assertThat(page.getContent().get(0).getCompletedActions()).isEqualTo(2);
        verify(sceneExecutionRepository).findVisibleHistory(any(), any(), any(), any(), any());
    }

    @Test
    void historyReturnsEmptyForPropertyOutsideAuthorizationSnapshot() {
        when(ownerPropertyAccessService.getAuthorizedPropertiesForOwner(OWNER_ID)).thenReturn(List.of(property));

        var page = service.list(OWNER_ID, 999L, null, null, 0, 20);

        assertThat(page).isEmpty();
        verifyNoInteractions(sceneExecutionRepository, sceneExecutionActionRepository);
    }

    private void preparePreflight(List<SceneAction> actions, SceneAction... actionDefinitions) {
        when(sceneRepository.findActiveById(SCENE_ID)).thenReturn(Optional.of(scene));
        when(ownerPropertyAccessService.getAuthorizedPropertyForOwner(OWNER_ID, PROPERTY_ID)).thenReturn(property);
        when(sceneExecutionRepository.findBySceneAndRequesterAndIdempotencyKey(anyLong(), anyLong(), anyString()))
                .thenReturn(Optional.empty());
        when(userRepository.findById(OWNER_ID)).thenReturn(Optional.of(owner));
        when(sceneActionRepository.findBySceneIdOrderByExecutionOrderAsc(SCENE_ID)).thenReturn(actions);
        when(parameterValidationService.normalizeAndValidate(any(), any(), any())).thenReturn(emptyParameters);
        when(deviceAuthorizationService.resolveOwnerDeviceCommandDetail(OWNER_ID, light.getId(), CapabilityCode.TURN_OFF.name()))
                .thenReturn(authorized(CapabilityCode.TURN_OFF));
        when(deviceAuthorizationService.resolveOwnerDeviceCommandDetail(OWNER_ID, curtain.getId(), CapabilityCode.CLOSE.name()))
                .thenReturn(authorized(CapabilityCode.CLOSE));
        when(controllerNodeRepository.findById(CONTROLLER_ID)).thenReturn(Optional.of(controller));
        when(deviceControllerBindingRepository.findByControllableDeviceId(anyLong()))
                .thenReturn(Optional.of(new com.casahost.backend.execution.entity.DeviceControllerBinding()));
        when(controllerOperationalStateRepository.findByControllerNodeId(CONTROLLER_ID))
                .thenReturn(Optional.of(controllerState));
        for (SceneAction action : actionDefinitions) {
            ControllableDevice device = action.getControllableDevice();
            when(controllableDeviceRepository.findById(device.getId())).thenReturn(Optional.of(device));
            when(deviceCapabilityRepository.findByControllableDeviceIdAndCapabilityCode(device.getId(), action.getCapabilityCode()))
                    .thenReturn(Optional.of(DeviceCapability.builder().controllableDevice(device)
                            .capabilityCode(action.getCapabilityCode()).valueType(ValueType.ACTION).build()));
        }
    }

    private ControllableDevice device(Long id, String key, String name, DeviceType type) {
        return ControllableDevice.builder().id(id).deviceKey(key).displayName(name).deviceType(type)
                .configurationStatus(ConfigurationStatus.ACTIVE).propertyId(PROPERTY_ID).controllerNodeId(CONTROLLER_ID)
                .build();
    }

    private SceneAction action(Long id, ControllableDevice device, CapabilityCode capability, int order) {
        return SceneAction.builder().id(id).scene(scene).controllableDevice(device).capabilityCode(capability)
                .parametersJson("{}").executionOrder(order).enabled(true).build();
    }

    private SceneExecutionAction snapshot(Long id, SceneAction action) {
        return SceneExecutionAction.builder().id(id).sceneAction(action).controllableDevice(action.getControllableDevice())
                .deviceKey(action.getControllableDevice().getDeviceKey())
                .deviceDisplayName(action.getControllableDevice().getDisplayName())
                .capabilityCode(action.getCapabilityCode().name()).parametersJson("{}")
                .executionOrder(action.getExecutionOrder()).status("PENDING").build();
    }

    private OwnerDeviceResponse authorized(CapabilityCode capability) {
        return OwnerDeviceResponse.builder().canView(true).canControl(true)
                .allowedCommands(List.of(capability.name())).build();
    }

    private DeviceCommand command(Long id, String requestId, Long deviceId) {
        return DeviceCommand.builder().id(id).requestId(requestId).controllableDeviceId(deviceId)
                .controllerNodeId(CONTROLLER_ID).requestedByUserId(OWNER_ID).capabilityCode("TURN_OFF")
                .parameters("{}").status(CommandStatus.SUCCESS).requestedAt(Instant.now())
                .expiresAt(Instant.now().plusSeconds(10)).protocolVersion("1").build();
    }

    private static final class DirectTransactionTemplate extends TransactionTemplate {
        @Override
        public <T> T execute(TransactionCallback<T> action) {
            return action.doInTransaction(null);
        }

        @Override
        public void executeWithoutResult(java.util.function.Consumer<org.springframework.transaction.TransactionStatus> action) {
            action.accept(null);
        }
    }
}
