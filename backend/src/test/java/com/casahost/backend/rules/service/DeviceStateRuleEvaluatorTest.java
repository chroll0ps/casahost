package com.casahost.backend.rules.service;

import com.casahost.backend.automation.AutomationOriginType;
import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.execution.event.DeviceStateCommittedEvent;
import com.casahost.backend.execution.event.DeviceStateProvenance;
import com.casahost.backend.execution.event.DeviceStateReason;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.rules.entity.Rule;
import com.casahost.backend.rules.entity.RuleComparisonOperator;
import com.casahost.backend.rules.entity.RuleConditionState;
import com.casahost.backend.rules.entity.RuleExecution;
import com.casahost.backend.rules.entity.RuleExecutionStatus;
import com.casahost.backend.rules.entity.RuleRuntimeState;
import com.casahost.backend.rules.entity.RuleTriggerType;
import com.casahost.backend.rules.entity.RuleValueType;
import com.casahost.backend.rules.repository.RuleExecutionRepository;
import com.casahost.backend.rules.repository.RuleRepository;
import com.casahost.backend.rules.repository.RuleRuntimeStateRepository;
import com.casahost.backend.scenes.entity.Scene;
import com.casahost.backend.users.entity.User;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.util.Optional;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class DeviceStateRuleEvaluatorTest {

    @Mock private RuleRepository ruleRepository;
    @Mock private RuleRuntimeStateRepository runtimeRepository;
    @Mock private RuleExecutionRepository executionRepository;
    @Mock private RuleExecutionCoordinator coordinator;
    @Mock private RuleConditionEvaluationService conditionEvaluationService;

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final TransactionTemplate transactionTemplate = new InlineTransactionTemplate();
    private DeviceStateRuleEvaluator evaluator;
    private Property property;
    private ControllableDevice light;
    private Rule rule;
    private RuleRuntimeState runtime;

    @BeforeEach
    void setUp() {
        evaluator = new DeviceStateRuleEvaluator(ruleRepository, runtimeRepository, executionRepository,
                coordinator, objectMapper, transactionTemplate, conditionEvaluationService);
        property = Property.builder().id(4L).name("Villa").build();
        light = ControllableDevice.builder().id(11L).propertyId(4L).roomId(2L).deviceKey("kitchen-light")
                .deviceType(DeviceType.LIGHT).configurationStatus(ConfigurationStatus.ACTIVE).build();
        Scene scene = Scene.builder().id(8L).property(property).active(true).build();
        rule = Rule.builder().id(7L).property(property).scene(scene).sourceDevice(light).name("Light on")
                .enabled(true).triggerType(RuleTriggerType.DEVICE_STATE_CHANGED).sourceField("power")
                .comparisonOperator(RuleComparisonOperator.EQ).comparisonValue("ON")
                .valueType(RuleValueType.ENUM).cooldownSeconds(0).createdByUser(User.builder().id(21L).build())
                .version(3L).build();
        runtime = RuleRuntimeState.builder().id(70L).rule(rule).conditionState(RuleConditionState.UNKNOWN)
                .triggerSequence(0L).configurationVersion(3L).lastProcessedStateRevision(0L).build();
        when(runtimeRepository.findByRuleIdForUpdate(7L)).thenReturn(Optional.of(runtime));
        lenient().when(executionRepository.saveAndFlush(any(RuleExecution.class))).thenAnswer(invocation -> {
            RuleExecution execution = invocation.getArgument(0);
            execution.setId(900L + (execution.getTriggerSequence() == null ? 0 : execution.getTriggerSequence()));
            return execution;
        });
    }

    @Test
    void unknownTrueAndUnknownFalseEstablishBaselineWithoutExecution() {
        assertNull(claim(event(1, "OFF", DeviceStateReason.EXTERNAL)));
        assertEquals(RuleConditionState.FALSE, runtime.getConditionState());
        assertEquals(1L, runtime.getLastProcessedStateRevision());

        runtime.setConditionState(RuleConditionState.UNKNOWN);
        runtime.setLastProcessedStateRevision(0L);
        assertNull(claim(event(2, "ON", DeviceStateReason.EXTERNAL)));
        assertEquals(RuleConditionState.TRUE, runtime.getConditionState());
        verify(executionRepository, never()).saveAndFlush(any());
    }

    @Test
    void falseTrueFiresOnceTrueTrueDoesNotAndFalseRearms() {
        assertNull(claim(event(1, "OFF", DeviceStateReason.EXTERNAL)));
        assertNotNull(claim(event(2, "ON", DeviceStateReason.EXTERNAL)));
        assertEquals(1L, runtime.getTriggerSequence());
        assertNull(claim(event(3, "ON", DeviceStateReason.EXTERNAL)));
        assertNull(claim(event(4, "OFF", DeviceStateReason.EXTERNAL)));
        assertEquals(RuleConditionState.FALSE, runtime.getConditionState());
        assertNotNull(claim(event(5, "ON", DeviceStateReason.EXTERNAL)));
        assertEquals(2L, runtime.getTriggerSequence());
    }

    @Test
    void stateChangedFalseStillEstablishesBaselineAndKnownRepeatConsumesRevision() {
        assertNull(claim(newEvent(1, "OFF", false, DeviceStateReason.EXTERNAL)));
        assertEquals(RuleConditionState.FALSE, runtime.getConditionState());
        assertNull(claim(newEvent(2, "OFF", false, DeviceStateReason.EXTERNAL)));
        assertEquals(2L, runtime.getLastProcessedStateRevision());
        verify(executionRepository, never()).saveAndFlush(any());
    }

    @Test
    void bootSyncUpdatesBaselineAndRearmsWithoutExecutionOrTriggerSequence() {
        runtime.setConditionState(RuleConditionState.TRUE);
        runtime.setTriggerSequence(4L);
        Instant lastTriggered = Instant.parse("2025-01-01T00:00:00Z");
        runtime.setLastTriggeredAt(lastTriggered);

        assertNull(claim(event(5, "OFF", DeviceStateReason.BOOT_SYNC)));
        assertEquals(RuleConditionState.FALSE, runtime.getConditionState());
        assertEquals(5L, runtime.getLastProcessedStateRevision());
        assertEquals(4L, runtime.getTriggerSequence());
        assertEquals(lastTriggered, runtime.getLastTriggeredAt());
        verify(executionRepository, never()).saveAndFlush(any());

        assertNotNull(claim(event(6, "ON", DeviceStateReason.COMMAND)));
        assertEquals(5L, runtime.getTriggerSequence());
    }

    @Test
    void oldOrDuplicateRevisionIsIgnoredWithoutChangingRuntime() {
        runtime.setConditionState(RuleConditionState.FALSE);
        runtime.setLastProcessedStateRevision(10L);
        assertNull(claim(event(10, "ON", DeviceStateReason.EXTERNAL)));
        assertEquals(RuleConditionState.FALSE, runtime.getConditionState());
        assertEquals(10L, runtime.getLastProcessedStateRevision());
        verify(executionRepository, never()).saveAndFlush(any());
    }

    @Test
    void outOfOrderOlderRevisionCannotRegressAProcessedState() {
        assertNull(claim(event(2, "OFF", DeviceStateReason.EXTERNAL)));
        assertEquals(RuleConditionState.FALSE, runtime.getConditionState());
        assertNotNull(claim(event(3, "ON", DeviceStateReason.EXTERNAL)));
        assertEquals(RuleConditionState.TRUE, runtime.getConditionState());
        assertNull(claim(event(2, "OFF", DeviceStateReason.EXTERNAL)));
        assertEquals(RuleConditionState.TRUE, runtime.getConditionState());
        assertEquals(3L, runtime.getLastProcessedStateRevision());
    }

    @Test
    void configurationChangeResetsRevisionAndEstablishesFreshBaseline() {
        runtime.setConditionState(RuleConditionState.FALSE);
        runtime.setLastProcessedStateRevision(42L);
        runtime.setConfigurationVersion(2L);
        assertNull(claim(event(1, "ON", DeviceStateReason.EXTERNAL)));
        assertEquals(RuleConditionState.TRUE, runtime.getConditionState());
        assertEquals(1L, runtime.getLastProcessedStateRevision());
        assertEquals(3L, runtime.getConfigurationVersion());
        verify(executionRepository, never()).saveAndFlush(any());
    }

    @Test
    void missingFieldConsumesRevisionWithoutChangingPredicate() {
        runtime.setConditionState(RuleConditionState.FALSE);
        assertNull(claim(new DeviceStateCommittedEvent(4L, 2L, 11L, "kitchen-light", null, "ctrl",
                "{\"power\":\"OFF\"}", "{\"brightness\":50}", 3L, true, "{\"state\":{\"brightness\":50}}",
                Instant.now(), DeviceStateProvenance.uncorrelated(), DeviceStateReason.EXTERNAL)));
        assertEquals(RuleConditionState.FALSE, runtime.getConditionState());
        assertEquals(3L, runtime.getLastProcessedStateRevision());
    }

    @Test
    void enumNeqAndNumericHysteresisUseRegistrySemantics() {
        rule.setComparisonOperator(RuleComparisonOperator.NEQ);
        rule.setComparisonValue("OFF");
        assertNull(claim(event(1, "OFF", DeviceStateReason.EXTERNAL)));
        assertNotNull(claim(event(2, "ON", DeviceStateReason.EXTERNAL)));

        rule.setSourceField("brightness");
        rule.setValueType(RuleValueType.NUMBER);
        rule.setComparisonOperator(RuleComparisonOperator.GTE);
        rule.setComparisonValue("80");
        rule.setResetValue("70");
        runtime.setConditionState(RuleConditionState.UNKNOWN);
        runtime.setLastProcessedStateRevision(0L);
        runtime.setTriggerSequence(0L);
        assertNull(claim(numericEvent(1, 70)));
        assertNotNull(claim(numericEvent(2, 85)));
        assertNull(claim(numericEvent(3, 90)));
        assertNull(claim(numericEvent(4, 65)));
        assertNotNull(claim(numericEvent(5, 82)));
        assertEquals(2L, runtime.getTriggerSequence());
    }

    @Test
    void cooldownSkipConsumesEdgeOnce() {
        rule.setCooldownSeconds(60);
        runtime.setConditionState(RuleConditionState.FALSE);
        runtime.setLastTriggeredAt(Instant.now());
        assertNull(claim(event(1, "ON", DeviceStateReason.EXTERNAL)));
        assertEquals(RuleConditionState.TRUE, runtime.getConditionState());
        assertEquals(1L, runtime.getTriggerSequence());
        RuleExecution skipped = latestSavedExecution();
        assertEquals(RuleExecutionStatus.SKIPPED, skipped.getStatus());
        assertEquals("COOLDOWN_ACTIVE", skipped.getFailureCode());
        assertNull(claim(event(2, "ON", DeviceStateReason.EXTERNAL)));
        verify(executionRepository).saveAndFlush(any(RuleExecution.class));
    }

    @Test
    void conditionFalseConsumesDeviceEdgeAndNeverDispatchesScene() throws Exception {
        assertNull(claim(event(1, "OFF", DeviceStateReason.COMMAND)));
        rule.setConditionTree("{\"type\":\"AND\",\"children\":["
                + "{\"type\":\"PREDICATE\",\"sourceType\":\"TELEMETRY\",\"sourceDeviceId\":11,"
                + "\"field\":\"temperature\",\"operator\":\"GTE\",\"value\":28},"
                + "{\"type\":\"PREDICATE\",\"sourceType\":\"TELEMETRY\",\"sourceDeviceId\":12,"
                + "\"field\":\"gasLevelPercent\",\"operator\":\"LT\",\"value\":60}]}");
        when(conditionEvaluationService.evaluate(any(Rule.class), any(DeviceStateCommittedEvent.class), org.mockito.ArgumentMatchers.isNull()))
                .thenReturn(new RuleConditionEvaluationService.Evaluation(
                        RuleConditionEvaluationService.ConditionResult.FALSE,
                        "{\"conditionResult\":\"FALSE\",\"evaluatedLeaves\":["
                                + "{\"sourceDeviceId\":11,\"field\":\"temperature\",\"result\":\"FALSE\"},"
                                + "{\"sourceDeviceId\":12,\"field\":\"gasLevelPercent\",\"result\":\"TRUE\"}]}",
                        "CONDITIONS_NOT_MET", false));

        assertNull(claim(event(2, "ON", DeviceStateReason.COMMAND)));
        RuleExecution skipped = latestSavedExecution();
        assertEquals(RuleExecutionStatus.SKIPPED, skipped.getStatus());
        assertEquals("CONDITIONS_NOT_MET", skipped.getFailureCode());
        assertNull(skipped.getSceneExecution());
        verify(coordinator, never()).dispatch(any(RuleTriggerClaim.class));
        verify(conditionEvaluationService).evaluate(any(Rule.class), any(DeviceStateCommittedEvent.class),
                org.mockito.ArgumentMatchers.isNull());
    }

    @Test
    void conditionTreeCannotFailOpenWhenEvaluationServiceIsUnavailable() {
        DeviceStateRuleEvaluator failClosedEvaluator = new DeviceStateRuleEvaluator(ruleRepository, runtimeRepository,
                executionRepository, coordinator, objectMapper, transactionTemplate);
        assertNull(failClosedEvaluator.claimIfRisingEdge(7L, event(1, "OFF", DeviceStateReason.COMMAND)));
        rule.setConditionTree("{\"type\":\"PREDICATE\",\"sourceType\":\"DEVICE_STATE\","
                + "\"sourceDeviceId\":11,\"field\":\"power\",\"operator\":\"EQ\",\"value\":\"ON\"}");
        runtime.setConditionState(RuleConditionState.FALSE);
        assertNull(failClosedEvaluator.claimIfRisingEdge(7L, event(2, "ON", DeviceStateReason.COMMAND)));
        RuleExecution skipped = latestSavedExecution();
        assertEquals(RuleExecutionStatus.SKIPPED, skipped.getStatus());
        assertEquals("CONDITION_CONFIGURATION_INVALID", skipped.getFailureCode());
        verify(coordinator, never()).dispatch(any(RuleTriggerClaim.class));
    }

    @Test
    void conditionTruePreservesNormalClaim() {
        assertNull(claim(event(1, "OFF", DeviceStateReason.COMMAND)));
        rule.setConditionTree("{\"type\":\"PREDICATE\",\"sourceType\":\"DEVICE_STATE\","
                + "\"sourceDeviceId\":11,\"field\":\"power\",\"operator\":\"EQ\",\"value\":\"ON\"}");
        when(conditionEvaluationService.evaluate(any(Rule.class), any(DeviceStateCommittedEvent.class), org.mockito.ArgumentMatchers.isNull()))
                .thenReturn(new RuleConditionEvaluationService.Evaluation(
                        RuleConditionEvaluationService.ConditionResult.TRUE,
                        "{\"conditionResult\":\"TRUE\",\"evaluatedLeaves\":[]}", null, false));
        when(conditionEvaluationService.mergeIntoTriggerSnapshot(any(String.class), any(String.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));
        RuleTriggerClaim claim = claim(event(2, "ON", DeviceStateReason.COMMAND));
        assertNotNull(claim);
        RuleExecution saved = latestSavedExecution();
        assertEquals(RuleExecutionStatus.CLAIMED, saved.getStatus());
    }

    @Test
    void conditionUnknownSkipsCandidateWithoutScene() {
        assertNull(claim(event(1, "OFF", DeviceStateReason.COMMAND)));
        rule.setConditionTree("{\"type\":\"PREDICATE\",\"sourceType\":\"DEVICE_STATE\","
                + "\"sourceDeviceId\":11,\"field\":\"power\",\"operator\":\"EQ\",\"value\":\"ON\"}");
        when(conditionEvaluationService.evaluate(any(Rule.class), any(DeviceStateCommittedEvent.class), org.mockito.ArgumentMatchers.isNull()))
                .thenReturn(new RuleConditionEvaluationService.Evaluation(
                        RuleConditionEvaluationService.ConditionResult.UNKNOWN,
                        "{\"conditionResult\":\"UNKNOWN\",\"evaluatedLeaves\":[]}",
                        "CONDITION_VALUE_UNAVAILABLE", false));
        when(conditionEvaluationService.mergeIntoTriggerSnapshot(any(String.class), any(String.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));

        assertNull(claim(event(2, "ON", DeviceStateReason.COMMAND)));
        RuleExecution skipped = latestSavedExecution();
        assertEquals(RuleExecutionStatus.SKIPPED, skipped.getStatus());
        assertEquals("CONDITION_VALUE_UNAVAILABLE", skipped.getFailureCode());
        verify(coordinator, never()).dispatch(any(RuleTriggerClaim.class));
    }

    @Test
    void correlatedRuleScenePreservesChainDepthAndParent() {
        runtime.setConditionState(RuleConditionState.FALSE);
        String chain = "11111111-1111-1111-1111-111111111111";
        DeviceStateProvenance provenance = DeviceStateProvenance.correlated("cmd-1", 300L, 400L,
                AutomationOriginType.RULE, chain, 2, null, 55L);
        RuleTriggerClaim claim = evaluator.claimIfRisingEdge(7L,
                new DeviceStateCommittedEvent(4L, 2L, 11L, "kitchen-light", null, "ctrl",
                        "{\"power\":\"OFF\"}", "{\"power\":\"ON\"}", 1L, true,
                        "{\"state\":{\"power\":\"ON\"}}", Instant.now(), provenance, DeviceStateReason.COMMAND));
        assertNotNull(claim);
        assertEquals(chain, claim.causalChainId());
        assertEquals(3, claim.automationDepth());
        assertEquals(55L, claim.parentRuleExecutionId());
    }

    @Test
    void loopCandidateIsSkippedWithoutSceneClaim() {
        runtime.setConditionState(RuleConditionState.FALSE);
        RuleExecution ancestor = RuleExecution.builder().id(55L).rule(rule).property(property)
                .status(RuleExecutionStatus.SUCCESS).parentRuleExecutionId(null).build();
        when(executionRepository.findWithRelationsById(55L)).thenReturn(Optional.of(ancestor));
        DeviceStateProvenance provenance = DeviceStateProvenance.correlated("cmd-1", 300L, 400L,
                AutomationOriginType.RULE, "11111111-1111-1111-1111-111111111111", 1, null, 55L);
        assertNull(claim(new DeviceStateCommittedEvent(4L, 2L, 11L, "kitchen-light", null, "ctrl",
                "{\"power\":\"OFF\"}", "{\"power\":\"ON\"}", 1L, true,
                "{\"state\":{\"power\":\"ON\"}}", Instant.now(), provenance, DeviceStateReason.COMMAND)));
        RuleExecution skipped = latestSavedExecution();
        assertEquals(RuleExecutionStatus.SKIPPED, skipped.getStatus());
        assertEquals("AUTOMATION_LOOP_DETECTED", skipped.getFailureCode());
        assertEquals(1L, runtime.getTriggerSequence());
    }

    @Test
    void depthNineIsSkippedWithoutSceneClaim() {
        runtime.setConditionState(RuleConditionState.FALSE);
        DeviceStateProvenance provenance = DeviceStateProvenance.correlated("cmd-1", 300L, 400L,
                AutomationOriginType.RULE, "11111111-1111-1111-1111-111111111111", 8, null, 55L);
        assertNull(claim(new DeviceStateCommittedEvent(4L, 2L, 11L, "kitchen-light", null, "ctrl",
                "{\"power\":\"OFF\"}", "{\"power\":\"ON\"}", 1L, true,
                "{\"state\":{\"power\":\"ON\"}}", Instant.now(), provenance, DeviceStateReason.COMMAND)));
        assertEquals("AUTOMATION_DEPTH_EXCEEDED", latestSavedExecution().getFailureCode());
    }

    @Test
    void depthEightIsAllowed() {
        runtime.setConditionState(RuleConditionState.FALSE);
        DeviceStateProvenance provenance = DeviceStateProvenance.correlated("cmd-1", 300L, 400L,
                AutomationOriginType.RULE, "11111111-1111-1111-1111-111111111111", 7, null, 55L);
        RuleTriggerClaim claim = evaluator.claimIfRisingEdge(7L,
                new DeviceStateCommittedEvent(4L, 2L, 11L, "kitchen-light", null, "ctrl",
                        "{\"power\":\"OFF\"}", "{\"power\":\"ON\"}", 1L, true,
                        "{\"state\":{\"power\":\"ON\"}}", Instant.now(), provenance, DeviceStateReason.COMMAND));
        assertNotNull(claim);
        assertEquals(8, claim.automationDepth());
    }

    @Test
    void inactiveOrArchivedRulesAreFailClosed() {
        rule.setEnabled(false);
        assertNull(claim(event(1, "ON", DeviceStateReason.EXTERNAL)));
        rule.setEnabled(true);
        rule.setDeletedAt(Instant.now());
        assertNull(claim(event(2, "ON", DeviceStateReason.EXTERNAL)));
        verify(executionRepository, never()).saveAndFlush(any());
    }

    @Test
    void evaluateUsesPropertyAndSourceScopedRulesAndDispatchesOnlyAClaim() {
        runtime.setConditionState(RuleConditionState.FALSE);
        when(ruleRepository.findEnabledDeviceStateRuleIdsByPropertyIdAndSourceDeviceId(4L, 11L))
                .thenReturn(List.of(7L));

        evaluator.evaluate(event(1, "OFF", DeviceStateReason.EXTERNAL));
        evaluator.evaluate(event(2, "ON", DeviceStateReason.EXTERNAL));

        verify(ruleRepository, org.mockito.Mockito.times(2))
                .findEnabledDeviceStateRuleIdsByPropertyIdAndSourceDeviceId(4L, 11L);
        verify(coordinator).dispatch(any(RuleTriggerClaim.class));
    }

    private RuleExecution latestSavedExecution() {
        var captor = org.mockito.ArgumentCaptor.forClass(RuleExecution.class);
        verify(executionRepository, atLeastOnce()).saveAndFlush(captor.capture());
        return captor.getAllValues().get(captor.getAllValues().size() - 1);
    }

    private RuleTriggerClaim claim(DeviceStateCommittedEvent event) {
        return evaluator.claimIfRisingEdge(7L, event);
    }

    private DeviceStateCommittedEvent event(long revision, String power, DeviceStateReason reason) {
        return newEvent(revision, power, true, reason);
    }

    private DeviceStateCommittedEvent newEvent(long revision, String power, boolean changed,
                                               DeviceStateReason reason) {
        return new DeviceStateCommittedEvent(4L, 2L, 11L, "kitchen-light", null, "ctrl",
                "{\"power\":\"OFF\"}", "{\"power\":\"" + power + "\"}", revision, changed,
                "{\"deviceKey\":\"kitchen-light\",\"state\":{\"power\":\"" + power + "\"}}",
                Instant.now(), DeviceStateProvenance.uncorrelated(), reason);
    }

    private DeviceStateCommittedEvent numericEvent(long revision, int brightness) {
        return new DeviceStateCommittedEvent(4L, 2L, 11L, "kitchen-light", null, "ctrl",
                "{\"brightness\":70}", "{\"brightness\":" + brightness + "}", revision, true,
                "{\"state\":{\"brightness\":" + brightness + "}}", Instant.now(),
                DeviceStateProvenance.uncorrelated(), DeviceStateReason.EXTERNAL);
    }

    private static final class InlineTransactionTemplate extends TransactionTemplate {
        @Override
        public <T> T execute(TransactionCallback<T> action) {
            return action.doInTransaction((TransactionStatus) null);
        }
    }
}
