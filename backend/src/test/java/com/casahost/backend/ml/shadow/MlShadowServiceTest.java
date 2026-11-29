package com.casahost.backend.ml.shadow;

import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.execution.entity.CommandStatus;
import com.casahost.backend.execution.entity.DeviceCommand;
import com.casahost.backend.execution.repository.DeviceCommandRepository;
import com.casahost.backend.ml.data.DataEnvironment;
import com.casahost.backend.ml.data.PhysicalSource;
import com.casahost.backend.ml.gateway.MlContracts;
import com.casahost.backend.ml.gateway.MlGateway;
import com.casahost.backend.ml.gateway.MlPseudonymizer;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.scenes.repository.SceneExecutionActionRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class MlShadowServiceTest {
    @Mock MlShadowAssignmentRepository assignmentRepository;
    @Mock MlShadowPredictionRepository predictionRepository;
    @Mock DeviceCommandRepository commandRepository;
    @Mock ControllableDeviceRepository deviceRepository;
    @Mock PropertyRepository propertyRepository;
    @Mock SceneExecutionActionRepository sceneExecutionActionRepository;
    @Mock MlGateway mlGateway;

    private MlShadowProperties properties;
    private MlShadowService service;

    @BeforeEach
    void setUp() {
        properties = new MlShadowProperties();
        properties.setEnabled(true);
        service = new MlShadowService(assignmentRepository, predictionRepository, commandRepository,
                deviceRepository, propertyRepository, sceneExecutionActionRepository, mlGateway, new MlPseudonymizer(""), properties,
                new MlShadowMetrics(), new ObjectMapper());
    }

    @Test
    void onlyOfflineValidatedComponentMayEnterShadow() {
        when(propertyRepository.findById(4L)).thenReturn(Optional.of(new Property()));
        assertThrows(IllegalArgumentException.class, () -> service.createAssignment(
                4L, "NEXT_ACTION", "TIME_WINDOW", "v1", "f1", "t1", "p1"));
        verifyNoInteractions(assignmentRepository);
    }

    @Test
    void abstentionIsPersistedWithoutOwnerFacingExecution() {
        Instant now = Instant.now();
        DeviceCommand command = DeviceCommand.builder().requestId("cmd-shadow-1")
                .controllableDeviceId(9L).requestedAt(now).status(CommandStatus.SUCCESS)
                .capabilityCode("TURN_ON").parameters("{}").dataEnvironment(DataEnvironment.DEVELOPMENT)
                .physicalSource(PhysicalSource.REAL_CONTROLLER).build();
        ControllableDevice device = ControllableDevice.builder().id(9L).propertyId(4L)
                .deviceType(DeviceType.LIGHT).build();
        MlShadowAssignment assignment = MlShadowAssignment.builder().id(12L).propertyId(4L)
                .modelFamily("NEXT_ACTION").modelComponent("ACTION_RANKER").modelVersion("v1")
                .status(MlShadowAssignmentStatus.SHADOW).startedAt(now).build();
        when(commandRepository.findByRequestId("cmd-shadow-1")).thenReturn(Optional.of(command));
        when(deviceRepository.findById(9L)).thenReturn(Optional.of(device));
        when(assignmentRepository.findByPropertyIdAndModelComponentAndStatusIn(eq(4L), eq("ACTION_RANKER"), anyCollection()))
                .thenReturn(List.of(assignment));
        when(predictionRepository.findPreviousUnresolvedForUpdate(anyLong(), anyLong(), any(), any(), any(), any()))
                .thenReturn(List.of());
        when(predictionRepository.findByPredictionRequestId("shadow-cmd-shadow-1")).thenReturn(Optional.empty());
        when(mlGateway.predictNextAction(anyString(), any(), anyString())).thenReturn(
                new MlContracts.NextActionPredictionResponse("pro_scope", "prediction-1", now, null,
                        "ABSTAIN", 0.469, null, null, null, "ranker-v1", "features-v1", "LOW_CONFIDENCE"));
        when(predictionRepository.saveAndFlush(any(MlShadowPrediction.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));

        MlShadowPrediction saved = service.observeSuccessfulManualCommand("cmd-shadow-1", "corr-1").orElseThrow();

        assertEquals(MlShadowPredictionDecision.ABSTAIN, saved.getPredictionDecision());
        assertEquals(MlShadowReconciliationStatus.ABSTAINED, saved.getReconciliationStatus());
        assertEquals("LOW_CONFIDENCE", saved.getAbstentionReason());
        verify(predictionRepository).saveAndFlush(any(MlShadowPrediction.class));
    }
}
