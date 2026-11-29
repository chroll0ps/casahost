package com.casahost.backend.execution.service;

import com.casahost.backend.automation.AutomationOriginType;
import com.casahost.backend.devices.dto.OwnerDeviceResponse;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.ControllerNode;
import com.casahost.backend.devices.entity.ControllerStatus;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.ControllerNodeRepository;
import com.casahost.backend.devices.service.MqttService;
import com.casahost.backend.execution.entity.CommandStatus;
import com.casahost.backend.execution.entity.ControllerAvailability;
import com.casahost.backend.execution.entity.ControllerOperationalState;
import com.casahost.backend.execution.entity.DeviceCommand;
import com.casahost.backend.execution.entity.DeviceControllerBinding;
import com.casahost.backend.execution.entity.DeviceOperationalState;
import com.casahost.backend.execution.event.DeviceStateCommittedEvent;
import com.casahost.backend.execution.event.DeviceStateCorrelationStatus;
import com.casahost.backend.execution.event.DeviceStateReason;
import com.casahost.backend.ml.data.DataEnvironment;
import com.casahost.backend.ml.data.DataEnvironmentProvider;
import com.casahost.backend.ml.shadow.MlShadowTriggerService;
import com.casahost.backend.execution.repository.ControllerOperationalStateRepository;
import com.casahost.backend.execution.repository.DeviceCommandRepository;
import com.casahost.backend.execution.repository.DeviceControllerBindingRepository;
import com.casahost.backend.execution.repository.DeviceOperationalStateRepository;
import com.casahost.backend.permissions.service.DeviceAuthorizationService;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.scenes.entity.SceneExecution;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.transaction.support.TransactionTemplate;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InOrder;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class DeviceExecutionTransactionRaceTest {

    private static final Long USER_ID = 7L;
    private static final Long DEVICE_ID = 14L;
    private static final Long CONTROLLER_ID = 3L;
    private static final String CONTROLLER_KEY = "ctrl_test";

    @Mock private DeviceAuthorizationService deviceAuthorizationService;
    @Mock private ControllableDeviceRepository controllableDeviceRepository;
    @Mock private ControllerNodeRepository controllerNodeRepository;
    @Mock private DeviceCommandRepository deviceCommandRepository;
    @Mock private DeviceControllerBindingRepository deviceControllerBindingRepository;
    @Mock private DeviceOperationalStateRepository deviceOperationalStateRepository;
    @Mock private ControllerOperationalStateRepository controllerOperationalStateRepository;
    @Mock private DeviceSseEmitterService deviceSseEmitterService;
    @Mock private DeviceCommandTransactionService deviceCommandTransactionService;
    @Mock private DeviceCommandCompletionService deviceCommandCompletionService;
    @Mock private MqttService mqttService;
    @Mock private ApplicationEventPublisher applicationEventPublisher;
    @Mock private TransactionTemplate deviceStateTransactionTemplate;
    @Mock private DataEnvironmentProvider dataEnvironmentProvider;
    @Mock private MlShadowTriggerService mlShadowTriggerService;

    @Spy private ObjectMapper objectMapper = new ObjectMapper();

    @InjectMocks
    private DeviceExecutionService deviceExecutionService;

    @org.junit.jupiter.api.BeforeEach
    void injectStateTransactionTemplate() {
        // The production service receives this collaborator through qualified
        // field injection; Mockito's constructor injection does not populate
        // that field, so wire the test double explicitly.
        ReflectionTestUtils.setField(deviceExecutionService, "deviceStateTransactionTemplate", deviceStateTransactionTemplate);
        lenient().when(dataEnvironmentProvider.current()).thenReturn(DataEnvironment.TEST);
    }

    @Test
    void committedPendingCommandIsPublishedBeforeConditionalSentBookkeeping() {
        AtomicReference<DeviceCommand> storedCommand = configureExecutableCommand("TURN_ON");

        when(mqttService.publishCommand(anyString(), anyString()))
                .thenReturn(MqttService.PublishResult.MQTT_PUBLISH_ACCEPTED);

        when(deviceCommandTransactionService.markSentIfPending(anyString(), any(Instant.class)))
                .thenAnswer(invocation -> {
                    DeviceCommand command = storedCommand.get();
                    if (command.getStatus() != CommandStatus.PENDING) {
                        return false;
                    }
                    command.setStatus(CommandStatus.SENT);
                    command.setSentAt(invocation.getArgument(1));
                    return true;
                });

        Map<String, Object> response = deviceExecutionService.executeOwnerCommand(
                USER_ID, DEVICE_ID, "TURN_ON", null);

        assertEquals("SENT", response.get("status"));
        assertNotNull(storedCommand.get().getSentAt());

        InOrder ordering = inOrder(deviceCommandTransactionService, mqttService);
        ordering.verify(deviceCommandTransactionService).createPending(any(DeviceCommand.class));
        ordering.verify(mqttService).publishCommand(anyString(), anyString());
        ordering.verify(deviceCommandTransactionService).markSentIfPending(anyString(), any(Instant.class));
    }

    @Test
    void immediateSuccessAckCannotBeDowngradedBackToSent() {
        AtomicReference<DeviceCommand> storedCommand = configureExecutableCommand("TURN_ON");

        doAnswer(invocation -> {
            DeviceCommand command = storedCommand.get();
            command.setStatus(CommandStatus.SUCCESS);
            command.setAcknowledgedAt(Instant.now());
            command.setCompletedAt(Instant.now());
            return MqttService.PublishResult.MQTT_PUBLISH_ACCEPTED;
        }).when(mqttService).publishCommand(anyString(), anyString());
        when(deviceCommandTransactionService.markSentIfPending(anyString(), any(Instant.class)))
                .thenAnswer(invocation -> storedCommand.get().getStatus() == CommandStatus.PENDING);

        Map<String, Object> response = deviceExecutionService.executeOwnerCommand(
                USER_ID, DEVICE_ID, "TURN_ON", null);

        assertEquals("SUCCESS", response.get("status"));
        assertEquals(CommandStatus.SUCCESS, storedCommand.get().getStatus());
        verify(deviceSseEmitterService, never())
                .emitDeviceEvent(anyLong(), org.mockito.ArgumentMatchers.eq("DEVICE_COMMAND_SENT"), any());
    }

    @Test
    void successfulAckCompletesCommittedCommandAndEmitsSuccess() {
        DeviceCommand command = DeviceCommand.builder()
                .id(501L)
                .requestId("cmd_committed")
                .controllableDeviceId(DEVICE_ID)
                .controllerNodeId(CONTROLLER_ID)
                .requestedByUserId(USER_ID)
                .capabilityCode("TURN_ON")
                .status(CommandStatus.SENT)
                .requestedAt(Instant.now())
                .expiresAt(Instant.now().plusSeconds(15))
                .build();
        ControllerNode controller = ControllerNode.builder()
                .id(CONTROLLER_ID)
                .controllerKey(CONTROLLER_KEY)
                .status(ControllerStatus.ACTIVE)
                .build();

        when(deviceCommandRepository.findByRequestId("cmd_committed")).thenReturn(Optional.of(command));
        when(controllerNodeRepository.findByControllerKey(CONTROLLER_KEY)).thenReturn(Optional.of(controller));

        deviceExecutionService.handleCommandAck(CONTROLLER_KEY, "cmd_committed", "SUCCESS", null);

        assertEquals(CommandStatus.SUCCESS, command.getStatus());
        assertNotNull(command.getAcknowledgedAt());
        assertNotNull(command.getCompletedAt());
        verify(deviceCommandRepository).save(command);
        verify(deviceSseEmitterService).emitCommandStatusAfterCommit(
                org.mockito.ArgumentMatchers.eq(DEVICE_ID),
                org.mockito.ArgumentMatchers.eq("DEVICE_COMMAND_SUCCESS"),
                org.mockito.ArgumentMatchers.argThat(event -> event != null
                        && "cmd_committed".equals(event.requestId())
                        && "SUCCESS".equals(event.status())));
        verify(deviceCommandCompletionService).notifyTerminalAfterCommit(
                "cmd_committed", CommandStatus.SUCCESS);
    }

    @Test
    void publishFailureMarksOnlyPendingCommandFailedAndNeverMarksSent() {
        AtomicReference<DeviceCommand> storedCommand = configureExecutableCommand("TURN_OFF");

        when(mqttService.publishCommand(anyString(), anyString()))
                .thenReturn(MqttService.PublishResult.MQTT_PUBLISH_EXCEPTION);
        when(deviceCommandTransactionService.markPublishFailedIfPending(anyString(), any(Instant.class)))
                .thenAnswer(invocation -> {
                    DeviceCommand command = storedCommand.get();
                    if (command.getStatus() != CommandStatus.PENDING) {
                        return false;
                    }
                    command.setStatus(CommandStatus.FAILED);
                    command.setFailureCode("MQTT_PUBLISH_FAILED");
                    command.setCompletedAt(invocation.getArgument(1));
                    return true;
                });

        Map<String, Object> response = deviceExecutionService.executeOwnerCommand(
                USER_ID, DEVICE_ID, "TURN_OFF", null);

        assertEquals("FAILED", response.get("status"));
        assertEquals("MQTT_PUBLISH_FAILED", storedCommand.get().getFailureCode());
        assertNotNull(storedCommand.get().getCompletedAt());
        verify(deviceCommandTransactionService, never())
                .markSentIfPending(anyString(), any(Instant.class));
    }

    @Test
    void disconnectedPublishResultUsesExistingFailureTransitionAndNeverMarksSent() {
        AtomicReference<DeviceCommand> storedCommand = configureExecutableCommand("TURN_ON");

        when(mqttService.publishCommand(anyString(), anyString()))
                .thenReturn(MqttService.PublishResult.MQTT_CLIENT_NOT_CONNECTED);
        when(deviceCommandTransactionService.markPublishFailedIfPending(anyString(), any(Instant.class)))
                .thenAnswer(invocation -> {
                    DeviceCommand command = storedCommand.get();
                    if (command.getStatus() != CommandStatus.PENDING) {
                        return false;
                    }
                    command.setStatus(CommandStatus.FAILED);
                    command.setFailureCode("MQTT_PUBLISH_FAILED");
                    command.setCompletedAt(invocation.getArgument(1));
                    return true;
                });

        Map<String, Object> response = deviceExecutionService.executeOwnerCommand(
                USER_ID, DEVICE_ID, "TURN_ON", null);

        assertEquals("FAILED", response.get("status"));
        assertEquals(CommandStatus.FAILED, storedCommand.get().getStatus());
        verify(mqttService).publishCommand(anyString(), anyString());
        verify(deviceCommandTransactionService).markPublishFailedIfPending(anyString(), any(Instant.class));
        verify(deviceCommandTransactionService, never()).markSentIfPending(anyString(), any(Instant.class));
        verify(deviceSseEmitterService, never()).emitDeviceEvent(
                anyLong(), org.mockito.ArgumentMatchers.eq("DEVICE_COMMAND_SENT"), any());
    }

    @Test
    void committedStateCapturesPreviousCurrentAndMonotonicRevision() {
        configureStateTransaction();
        ControllerNode controller = ControllerNode.builder().id(CONTROLLER_ID).controllerKey(CONTROLLER_KEY)
                .propertyId(9L).status(ControllerStatus.ACTIVE).build();
        ControllableDevice device = ControllableDevice.builder().id(DEVICE_ID).deviceKey("dev_bedroom_light")
                .controllerNodeId(CONTROLLER_ID).propertyId(9L).build();
        DeviceOperationalState state = DeviceOperationalState.builder()
                .controllableDeviceId(DEVICE_ID)
                .statePayload("{\"deviceKey\":\"dev_bedroom_light\",\"state\":{\"power\":\"OFF\"}}")
                .stateRevision(12L)
                .lastConfirmedAt(Instant.now().minusSeconds(5))
                .build();

        when(controllerNodeRepository.findByControllerKey(CONTROLLER_KEY)).thenReturn(Optional.of(controller));
        when(controllableDeviceRepository.findByDeviceKey("dev_bedroom_light")).thenReturn(Optional.of(device));
        when(deviceOperationalStateRepository.findByControllableDeviceIdForUpdate(DEVICE_ID))
                .thenReturn(Optional.of(state));

        deviceExecutionService.handleDeviceState(CONTROLLER_KEY, "dev_bedroom_light",
                "{\"deviceKey\":\"dev_bedroom_light\",\"state\":{\"power\":\"ON\"},\"protocolVersion\":\"1\"}");

        assertNotNull(state.getLastConfirmedAt());
        verify(deviceOperationalStateRepository).save(state);
        verify(applicationEventPublisher).publishEvent((Object) org.mockito.ArgumentMatchers.argThat(value -> {
            if (!(value instanceof DeviceStateCommittedEvent event)) return false;
            return event.stateRevision() == 13L
                    && event.stateChanged()
                    && event.provenance().correlationStatus() == DeviceStateCorrelationStatus.UNCORRELATED
                    && event.stateReason() == DeviceStateReason.UNKNOWN
                    && event.previousStateJson().contains("OFF")
                    && event.currentStateJson().contains("ON")
                    && event.deviceId().equals(DEVICE_ID);
        }));
        verify(deviceSseEmitterService, never()).emitDeviceEvent(anyLong(), anyString(), any());
    }

    @Test
    void malformedStateDoesNotPersistOrPublish() {
        configureStateTransaction();
        ControllerNode controller = ControllerNode.builder().id(CONTROLLER_ID).controllerKey(CONTROLLER_KEY)
                .propertyId(9L).status(ControllerStatus.ACTIVE).build();
        ControllableDevice device = ControllableDevice.builder().id(DEVICE_ID).deviceKey("dev_bedroom_light")
                .controllerNodeId(CONTROLLER_ID).propertyId(9L).build();
        when(controllerNodeRepository.findByControllerKey(CONTROLLER_KEY)).thenReturn(Optional.of(controller));
        when(controllableDeviceRepository.findByDeviceKey("dev_bedroom_light")).thenReturn(Optional.of(device));

        assertThrows(IllegalArgumentException.class, () ->
                deviceExecutionService.handleDeviceState(CONTROLLER_KEY, "dev_bedroom_light", "not-json"));

        verify(deviceOperationalStateRepository, never()).findByControllableDeviceIdForUpdate(anyLong());
        verify(deviceOperationalStateRepository, never()).save(any(DeviceOperationalState.class));
        verify(applicationEventPublisher, never()).publishEvent(any());
        verify(deviceSseEmitterService, never()).emitDeviceEvent(anyLong(), anyString(), any());
    }

    @Test
    void repeatedStateStillAdvancesRevisionButIsMarkedAsNoValueChange() {
        configureStateTransaction();
        ControllerNode controller = ControllerNode.builder().id(CONTROLLER_ID).controllerKey(CONTROLLER_KEY)
                .propertyId(9L).status(ControllerStatus.ACTIVE).build();
        ControllableDevice device = ControllableDevice.builder().id(DEVICE_ID).deviceKey("dev_bedroom_light")
                .controllerNodeId(CONTROLLER_ID).propertyId(9L).build();
        DeviceOperationalState state = DeviceOperationalState.builder()
                .controllableDeviceId(DEVICE_ID)
                .statePayload("{\"state\":{\"power\":\"ON\"}}")
                .stateRevision(7L)
                .lastConfirmedAt(Instant.now().minusSeconds(5))
                .build();
        when(controllerNodeRepository.findByControllerKey(CONTROLLER_KEY)).thenReturn(Optional.of(controller));
        when(controllableDeviceRepository.findByDeviceKey("dev_bedroom_light")).thenReturn(Optional.of(device));
        when(deviceOperationalStateRepository.findByControllableDeviceIdForUpdate(DEVICE_ID))
                .thenReturn(Optional.of(state));

        deviceExecutionService.handleDeviceState(CONTROLLER_KEY, "dev_bedroom_light",
                "{\"deviceKey\":\"dev_bedroom_light\",\"state\":{\"power\":\"ON\"}}");

        assertEquals(8L, state.getStateRevision());
        verify(applicationEventPublisher).publishEvent((Object) org.mockito.ArgumentMatchers.argThat(value ->
                value instanceof DeviceStateCommittedEvent event
                        && !event.stateChanged()
                        && event.stateRevision() == 8L));
    }

    @Test
    void duplicateCommandStateWithSameRequestIdIsIdempotent() {
        configureStateTransaction();
        ControllerNode controller = ControllerNode.builder().id(CONTROLLER_ID).controllerKey(CONTROLLER_KEY)
                .propertyId(9L).status(ControllerStatus.ACTIVE).build();
        ControllableDevice device = ControllableDevice.builder().id(DEVICE_ID).deviceKey("dev_bedroom_light")
                .controllerNodeId(CONTROLLER_ID).propertyId(9L).build();
        DeviceOperationalState state = DeviceOperationalState.builder()
                .controllableDeviceId(DEVICE_ID)
                .statePayload("{\"deviceKey\":\"dev_bedroom_light\",\"requestId\":\"cmd_duplicate\",\"stateReason\":\"COMMAND\",\"state\":{\"power\":\"ON\"}}")
                .stateRevision(7L)
                .lastConfirmedAt(Instant.now().minusSeconds(5))
                .build();

        when(controllerNodeRepository.findByControllerKey(CONTROLLER_KEY)).thenReturn(Optional.of(controller));
        when(controllableDeviceRepository.findByDeviceKey("dev_bedroom_light")).thenReturn(Optional.of(device));
        when(deviceCommandRepository.findByRequestId("cmd_duplicate")).thenReturn(Optional.empty());
        when(deviceOperationalStateRepository.findByControllableDeviceIdForUpdate(DEVICE_ID))
                .thenReturn(Optional.of(state));

        deviceExecutionService.handleDeviceState(CONTROLLER_KEY, "dev_bedroom_light",
                "{\"deviceKey\":\"dev_bedroom_light\",\"requestId\":\"cmd_duplicate\",\"stateReason\":\"COMMAND\",\"state\":{\"power\":\"ON\"}}");

        assertEquals(7L, state.getStateRevision());
        verify(deviceOperationalStateRepository, never()).save(any(DeviceOperationalState.class));
        verify(applicationEventPublisher, never()).publishEvent(any());
    }

    @Test
    void validRequestIdResolvesExactSceneProvenance() {
        configureStateTransaction();
        ControllerNode controller = ControllerNode.builder().id(CONTROLLER_ID).controllerKey(CONTROLLER_KEY)
                .propertyId(9L).status(ControllerStatus.ACTIVE).build();
        ControllableDevice device = ControllableDevice.builder().id(DEVICE_ID).deviceKey("dev_bedroom_light")
                .controllerNodeId(CONTROLLER_ID).propertyId(9L).build();
        Property property = new Property();
        property.setId(9L);
        SceneExecution scene = SceneExecution.builder()
                .id(701L)
                .property(property)
                .originType(AutomationOriginType.RULE)
                .originRuleExecutionId(801L)
                .causalChainId("123e4567-e89b-12d3-a456-426614174000")
                .automationDepth(1)
                .build();
        DeviceCommand command = DeviceCommand.builder()
                .id(601L)
                .requestId("cmd_correlation")
                .controllableDeviceId(DEVICE_ID)
                .controllerNodeId(CONTROLLER_ID)
                .sceneExecution(scene)
                .build();
        DeviceOperationalState state = DeviceOperationalState.builder()
                .controllableDeviceId(DEVICE_ID)
                .statePayload("{\"state\":{\"power\":\"OFF\"}}")
                .stateRevision(4L)
                .lastConfirmedAt(Instant.now().minusSeconds(1))
                .build();

        when(controllerNodeRepository.findByControllerKey(CONTROLLER_KEY)).thenReturn(Optional.of(controller));
        when(controllableDeviceRepository.findByDeviceKey("dev_bedroom_light")).thenReturn(Optional.of(device));
        when(deviceCommandRepository.findByRequestId("cmd_correlation")).thenReturn(Optional.of(command));
        when(deviceOperationalStateRepository.findByControllableDeviceIdForUpdate(DEVICE_ID))
                .thenReturn(Optional.of(state));

        deviceExecutionService.handleDeviceState(CONTROLLER_KEY, "dev_bedroom_light",
                "{\"deviceKey\":\"dev_bedroom_light\",\"requestId\":\"cmd_correlation\",\"state\":{\"power\":\"ON\"}}");

        verify(applicationEventPublisher).publishEvent((Object) org.mockito.ArgumentMatchers.argThat(value -> {
            if (!(value instanceof DeviceStateCommittedEvent event)) return false;
            return event.provenance().correlationStatus() == DeviceStateCorrelationStatus.CORRELATED
                    && "cmd_correlation".equals(event.provenance().requestId())
                    && event.provenance().deviceCommandId().equals(601L)
                    && event.provenance().sceneExecutionId().equals(701L)
                    && event.provenance().originType() == AutomationOriginType.RULE
                    && event.provenance().originRuleExecutionId().equals(801L)
                    && event.provenance().causalChainId().equals(scene.getCausalChainId())
                    && event.stateReason() == DeviceStateReason.COMMAND;
        }));
    }

    @Test
    void unknownRequestIdPersistsStateWithoutTrustedLineage() {
        configureStateTransaction();
        ControllerNode controller = ControllerNode.builder().id(CONTROLLER_ID).controllerKey(CONTROLLER_KEY)
                .propertyId(9L).status(ControllerStatus.ACTIVE).build();
        ControllableDevice device = ControllableDevice.builder().id(DEVICE_ID).deviceKey("dev_bedroom_light")
                .controllerNodeId(CONTROLLER_ID).propertyId(9L).build();
        DeviceOperationalState state = DeviceOperationalState.builder()
                .controllableDeviceId(DEVICE_ID).stateRevision(1L).build();
        when(controllerNodeRepository.findByControllerKey(CONTROLLER_KEY)).thenReturn(Optional.of(controller));
        when(controllableDeviceRepository.findByDeviceKey("dev_bedroom_light")).thenReturn(Optional.of(device));
        when(deviceOperationalStateRepository.findByControllableDeviceIdForUpdate(DEVICE_ID))
                .thenReturn(Optional.of(state));
        when(deviceCommandRepository.findByRequestId("cmd_unknown")).thenReturn(Optional.empty());

        deviceExecutionService.handleDeviceState(CONTROLLER_KEY, "dev_bedroom_light",
                "{\"requestId\":\"cmd_unknown\",\"state\":{\"power\":\"ON\"}}");

        verify(applicationEventPublisher).publishEvent((Object) org.mockito.ArgumentMatchers.argThat(value -> {
            if (!(value instanceof DeviceStateCommittedEvent event)) return false;
            return event.provenance().correlationStatus() == DeviceStateCorrelationStatus.INVALID_CORRELATION
                    && event.provenance().requestId().equals("cmd_unknown")
                    && event.provenance().deviceCommandId() == null
                    && event.provenance().originType() == null;
        }));
    }

    @Test
    void malformedRequestIdDoesNotRejectOtherwiseValidState() {
        configureStateTransaction();
        ControllerNode controller = ControllerNode.builder().id(CONTROLLER_ID).controllerKey(CONTROLLER_KEY)
                .propertyId(9L).status(ControllerStatus.ACTIVE).build();
        ControllableDevice device = ControllableDevice.builder().id(DEVICE_ID).deviceKey("dev_bedroom_light")
                .controllerNodeId(CONTROLLER_ID).propertyId(9L).build();
        DeviceOperationalState state = DeviceOperationalState.builder()
                .controllableDeviceId(DEVICE_ID).stateRevision(3L).build();
        when(controllerNodeRepository.findByControllerKey(CONTROLLER_KEY)).thenReturn(Optional.of(controller));
        when(controllableDeviceRepository.findByDeviceKey("dev_bedroom_light")).thenReturn(Optional.of(device));
        when(deviceOperationalStateRepository.findByControllableDeviceIdForUpdate(DEVICE_ID))
                .thenReturn(Optional.of(state));

        deviceExecutionService.handleDeviceState(CONTROLLER_KEY, "dev_bedroom_light",
                "{\"requestId\":\"\",\"state\":{\"power\":\"ON\"}}");

        assertEquals(4L, state.getStateRevision());
        verify(deviceOperationalStateRepository).save(state);
        verify(applicationEventPublisher).publishEvent((Object) org.mockito.ArgumentMatchers.argThat(value ->
                value instanceof DeviceStateCommittedEvent event
                        && event.provenance().correlationStatus() == DeviceStateCorrelationStatus.INVALID_CORRELATION));
    }

    @Test
    void bootSyncReconcilesStateWithoutCommandLineage() {
        configureStateTransaction();
        ControllerNode controller = ControllerNode.builder().id(CONTROLLER_ID).controllerKey(CONTROLLER_KEY)
                .propertyId(9L).status(ControllerStatus.ACTIVE).build();
        ControllableDevice device = ControllableDevice.builder().id(DEVICE_ID).deviceKey("dev_bedroom_light")
                .controllerNodeId(CONTROLLER_ID).propertyId(9L).build();
        DeviceOperationalState state = DeviceOperationalState.builder()
                .controllableDeviceId(DEVICE_ID)
                .statePayload("{\"state\":{\"power\":\"ON\"}}")
                .stateRevision(9L)
                .lastConfirmedAt(Instant.now().minusSeconds(5))
                .build();
        when(controllerNodeRepository.findByControllerKey(CONTROLLER_KEY)).thenReturn(Optional.of(controller));
        when(controllableDeviceRepository.findByDeviceKey("dev_bedroom_light")).thenReturn(Optional.of(device));
        when(deviceOperationalStateRepository.findByControllableDeviceIdForUpdate(DEVICE_ID))
                .thenReturn(Optional.of(state));

        deviceExecutionService.handleDeviceState(CONTROLLER_KEY, "dev_bedroom_light",
                "{\"deviceKey\":\"dev_bedroom_light\",\"stateReason\":\"BOOT_SYNC\",\"state\":{\"power\":\"OFF\"},\"protocolVersion\":\"1\"}");

        assertEquals(10L, state.getStateRevision());
        verify(applicationEventPublisher).publishEvent((Object) org.mockito.ArgumentMatchers.argThat(value -> {
            if (!(value instanceof DeviceStateCommittedEvent event)) return false;
            return event.stateReason() == DeviceStateReason.BOOT_SYNC
                    && event.provenance().correlationStatus() == DeviceStateCorrelationStatus.UNCORRELATED
                    && event.provenance().requestId() == null
                    && event.previousStateJson().contains("ON")
                    && event.currentStateJson().contains("OFF");
        }));
    }

    @Test
    void bootSyncRequestIdCannotInheritHistoricalCommandLineage() {
        configureStateTransaction();
        ControllerNode controller = ControllerNode.builder().id(CONTROLLER_ID).controllerKey(CONTROLLER_KEY)
                .propertyId(9L).status(ControllerStatus.ACTIVE).build();
        ControllableDevice device = ControllableDevice.builder().id(DEVICE_ID).deviceKey("dev_bedroom_light")
                .controllerNodeId(CONTROLLER_ID).propertyId(9L).build();
        DeviceOperationalState state = DeviceOperationalState.builder()
                .controllableDeviceId(DEVICE_ID)
                .stateRevision(1L)
                .build();
        when(controllerNodeRepository.findByControllerKey(CONTROLLER_KEY)).thenReturn(Optional.of(controller));
        when(controllableDeviceRepository.findByDeviceKey("dev_bedroom_light")).thenReturn(Optional.of(device));
        when(deviceOperationalStateRepository.findByControllableDeviceIdForUpdate(DEVICE_ID))
                .thenReturn(Optional.of(state));

        deviceExecutionService.handleDeviceState(CONTROLLER_KEY, "dev_bedroom_light",
                "{\"requestId\":\"cmd_old_boot\",\"stateReason\":\"BOOT_SYNC\",\"state\":{\"power\":\"OFF\"}}");

        verify(applicationEventPublisher).publishEvent((Object) org.mockito.ArgumentMatchers.argThat(value ->
                value instanceof DeviceStateCommittedEvent event
                        && event.stateReason() == DeviceStateReason.BOOT_SYNC
                        && event.provenance().correlationStatus() == DeviceStateCorrelationStatus.INVALID_CORRELATION
                        && event.provenance().requestId() == null
                        && event.provenance().deviceCommandId() == null));
    }

    private void configureStateTransaction() {
        doAnswer(invocation -> {
            java.util.function.Consumer<org.springframework.transaction.TransactionStatus> callback =
                    invocation.getArgument(0);
            callback.accept(null);
            return null;
        }).when(deviceStateTransactionTemplate).executeWithoutResult(any());
    }

    private AtomicReference<DeviceCommand> configureExecutableCommand(String capabilityCode) {
        OwnerDeviceResponse authorization = OwnerDeviceResponse.builder()
                .canView(true)
                .canControl(true)
                .allowedCommands(List.of(capabilityCode))
                .build();
        ControllableDevice device = ControllableDevice.builder()
                .id(DEVICE_ID)
                .deviceKey("dev_bedroom_light")
                .controllerNodeId(CONTROLLER_ID)
                .build();
        ControllerNode controller = ControllerNode.builder()
                .id(CONTROLLER_ID)
                .controllerKey(CONTROLLER_KEY)
                .status(ControllerStatus.ACTIVE)
                .configurationVersion(14L)
                .build();
        DeviceControllerBinding binding = DeviceControllerBinding.builder()
                .controllableDeviceId(DEVICE_ID)
                .build();
        ControllerOperationalState operationalState = ControllerOperationalState.builder()
                .controllerNodeId(CONTROLLER_ID)
                .availabilityStatus(ControllerAvailability.ONLINE)
                .appliedConfigurationVersion(14L)
                .lastSeenAt(Instant.now())
                .build();
        AtomicReference<DeviceCommand> storedCommand = new AtomicReference<>();

        when(deviceAuthorizationService.resolveOwnerDeviceDetail(USER_ID, DEVICE_ID)).thenReturn(authorization);
        when(controllableDeviceRepository.findById(DEVICE_ID)).thenReturn(Optional.of(device));
        when(controllerNodeRepository.findById(CONTROLLER_ID)).thenReturn(Optional.of(controller));
        when(deviceControllerBindingRepository.findByControllableDeviceId(DEVICE_ID)).thenReturn(Optional.of(binding));
        when(controllerOperationalStateRepository.findByControllerNodeId(CONTROLLER_ID))
                .thenReturn(Optional.of(operationalState));
        when(deviceCommandTransactionService.createPending(any(DeviceCommand.class)))
                .thenAnswer(invocation -> {
                    DeviceCommand command = invocation.getArgument(0);
                    command.setId(501L);
                    storedCommand.set(command);
                    return command;
                });
        when(deviceCommandRepository.findByRequestId(anyString()))
                .thenAnswer(invocation -> Optional.ofNullable(storedCommand.get()));

        return storedCommand;
    }
}
