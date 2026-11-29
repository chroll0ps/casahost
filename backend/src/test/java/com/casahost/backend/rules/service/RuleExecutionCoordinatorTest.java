package com.casahost.backend.rules.service;

import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.rules.entity.Rule;
import com.casahost.backend.rules.entity.RuleExecution;
import com.casahost.backend.rules.entity.RuleExecutionStatus;
import com.casahost.backend.scenes.dto.SceneExecutionResponse;
import com.casahost.backend.scenes.entity.Scene;
import com.casahost.backend.scenes.entity.SceneExecution;
import com.casahost.backend.scenes.repository.SceneExecutionRepository;
import com.casahost.backend.scenes.service.SceneExecutionCompletionService;
import com.casahost.backend.scenes.service.SceneExecutionService;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.rules.repository.RuleExecutionRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.TransactionStatus;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.util.Optional;
import java.util.concurrent.CompletableFuture;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class RuleExecutionCoordinatorTest {

    private final RuleExecutionRepository executionRepository = mock(RuleExecutionRepository.class);
    private final SceneExecutionRepository sceneExecutionRepository = mock(SceneExecutionRepository.class);
    private final ControllableDeviceRepository deviceRepository = mock(ControllableDeviceRepository.class);
    private final SceneExecutionService sceneExecutionService = mock(SceneExecutionService.class);
    private final SceneExecutionCompletionService completionService = mock(SceneExecutionCompletionService.class);
    private final ThreadPoolTaskExecutor executor = mock(ThreadPoolTaskExecutor.class);
    private final TransactionTemplate transactionTemplate = new InlineTransactionTemplate();

    private RuleExecution ruleExecution;
    private SceneExecution sceneExecution;

    @BeforeEach
    void setUp() {
        Property property = Property.builder().id(4L).name("Villa").build();
        ControllableDevice device = ControllableDevice.builder().id(11L).propertyId(4L)
                .deviceType(DeviceType.TEMPERATURE_SENSOR).configurationStatus(ConfigurationStatus.ACTIVE).build();
        Scene scene = Scene.builder().id(8L).property(property).active(true).build();
        Rule rule = Rule.builder().id(7L).property(property).scene(scene).sourceDevice(device)
                .enabled(true).version(3L).build();
        ruleExecution = RuleExecution.builder().id(900L).rule(rule).property(property)
                .status(RuleExecutionStatus.CLAIMED).triggerSequence(1L)
                .idempotencyKey("rule:7:1").safeTriggerSnapshot(
                        "{\"propertyId\":4,\"sceneId\":8,\"actorId\":21,\"sourceDeviceId\":11}")
                .build();
        sceneExecution = SceneExecution.builder().id(45L).scene(scene).property(property)
                .status("SUCCESS").build();

        when(executionRepository.findById(900L)).thenReturn(Optional.of(ruleExecution));
        when(sceneExecutionRepository.findById(45L)).thenReturn(Optional.of(sceneExecution));
        when(deviceRepository.findById(11L)).thenReturn(Optional.of(device));
        when(completionService.awaitTerminalStatus(45L)).thenReturn(CompletableFuture.completedFuture("SUCCESS"));
        when(executionRepository.save(any(RuleExecution.class))).thenAnswer(invocation -> invocation.getArgument(0));
    }

    @Test
    void claimsThroughSceneServiceAndMapsTerminalSuccess() {
        when(sceneExecutionService.execute(eq(21L), eq(8L), eq("rule:7:1"), any()))
                .thenReturn(SceneExecutionResponse.builder().executionId(45L).status("PENDING").build());

        newCoordinator().dispatch(new RuleTriggerClaim(900L, 7L, 4L, 8L, 21L, 11L,
                1L, 3L, "rule:7:1", ruleExecution.getSafeTriggerSnapshot()));

        verify(sceneExecutionService).execute(eq(21L), eq(8L), eq("rule:7:1"), any());
        assertEquals(RuleExecutionStatus.SUCCESS, ruleExecution.getStatus());
        assertEquals(45L, ruleExecution.getSceneExecution().getId());
    }

    @Test
    void sceneDispatchFailureIsDurablyFailed() {
        when(sceneExecutionService.execute(eq(21L), eq(8L), eq("rule:7:1"), any()))
                .thenThrow(new IllegalStateException("controller offline"));

        newCoordinator().dispatch(new RuleTriggerClaim(900L, 7L, 4L, 8L, 21L, 11L,
                1L, 3L, "rule:7:1", ruleExecution.getSafeTriggerSnapshot()));

        assertEquals(RuleExecutionStatus.FAILED, ruleExecution.getStatus());
        assertEquals("SCENE_EXECUTION_FAILED", ruleExecution.getFailureCode());
    }

    @Test
    void configurationEditBetweenClaimAndDispatchFailsClosed() {
        ruleExecution.getRule().setVersion(4L);

        newCoordinator().dispatch(new RuleTriggerClaim(900L, 7L, 4L, 8L, 21L, 11L,
                1L, 3L, "rule:7:1", ruleExecution.getSafeTriggerSnapshot()));

        verify(sceneExecutionService, org.mockito.Mockito.never()).execute(any(), any(), any(), any());
        assertEquals(RuleExecutionStatus.FAILED, ruleExecution.getStatus());
        assertEquals("RULE_NO_LONGER_ACTIVE", ruleExecution.getFailureCode());
    }

    private RuleExecutionCoordinator newCoordinator() {
        return new RuleExecutionCoordinator(executionRepository, sceneExecutionRepository, deviceRepository,
                sceneExecutionService, completionService, new ObjectMapper(), transactionTemplate, executor);
    }

    private static final class InlineTransactionTemplate extends TransactionTemplate {
        @Override
        public <T> T execute(TransactionCallback<T> action) {
            return action.doInTransaction(null);
        }

        @Override
        public void executeWithoutResult(java.util.function.Consumer<TransactionStatus> action) {
            action.accept(null);
        }
    }
}
