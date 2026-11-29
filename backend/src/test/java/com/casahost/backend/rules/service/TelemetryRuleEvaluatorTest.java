package com.casahost.backend.rules.service;

import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.rules.entity.Rule;
import com.casahost.backend.rules.entity.RuleComparisonOperator;
import com.casahost.backend.rules.entity.RuleConditionState;
import com.casahost.backend.rules.entity.RuleExecution;
import com.casahost.backend.rules.entity.RuleExecutionStatus;
import com.casahost.backend.rules.entity.RuleRuntimeState;
import com.casahost.backend.rules.entity.RuleTriggerType;
import com.casahost.backend.rules.entity.RuleValueType;
import com.casahost.backend.rules.event.TelemetryCommittedEvent;
import com.casahost.backend.rules.repository.RuleExecutionRepository;
import com.casahost.backend.rules.repository.RuleRepository;
import com.casahost.backend.rules.repository.RuleRuntimeStateRepository;
import com.casahost.backend.users.entity.User;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class TelemetryRuleEvaluatorTest {

    @Mock private RuleRepository ruleRepository;
    @Mock private RuleRuntimeStateRepository runtimeRepository;
    @Mock private RuleExecutionRepository executionRepository;
    @Mock private RuleExecutionCoordinator coordinator;
    @Mock private RuleConditionEvaluationService conditionEvaluationService;
    @Mock private TransactionTemplate transactionTemplate;

    private final ObjectMapper objectMapper = new ObjectMapper();
    private TelemetryRuleEvaluator evaluator;
    private Property property;
    private ControllableDevice sourceDevice;
    private Rule rule;
    private RuleRuntimeState runtime;
    private TelemetryCommittedEvent event;

    @BeforeEach
    void setUp() throws Exception {
        evaluator = new TelemetryRuleEvaluator(ruleRepository, runtimeRepository, executionRepository,
                coordinator, objectMapper, transactionTemplate, conditionEvaluationService);
        property = Property.builder().id(4L).name("Villa").build();
        sourceDevice = ControllableDevice.builder().id(11L).propertyId(4L).deviceKey("temperature-11")
                .deviceType(DeviceType.TEMPERATURE_SENSOR).configurationStatus(ConfigurationStatus.ACTIVE).build();
        rule = Rule.builder().id(7L).property(property).scene(com.casahost.backend.scenes.entity.Scene.builder()
                        .id(8L).property(property).active(true).build())
                .sourceDevice(sourceDevice).name("High temperature").enabled(true)
                .triggerType(RuleTriggerType.TELEMETRY_THRESHOLD).sourceField("temperature")
                .comparisonOperator(RuleComparisonOperator.GTE).comparisonValue("28")
                .resetValue("27").valueType(RuleValueType.NUMBER).cooldownSeconds(0)
                .createdByUser(User.builder().id(21L).build()).version(3L).build();
        runtime = RuleRuntimeState.builder().id(70L).rule(rule).conditionState(RuleConditionState.UNKNOWN)
                .triggerSequence(0L).configurationVersion(3L).build();
        event = new TelemetryCommittedEvent(4L, 11L, "temperature-11", "{}", Instant.now());
        when(runtimeRepository.findByRuleIdForUpdate(7L)).thenReturn(Optional.of(runtime));
        lenient().when(executionRepository.saveAndFlush(any(RuleExecution.class))).thenAnswer(invocation -> {
            RuleExecution execution = invocation.getArgument(0);
            execution.setId(900L + (execution.getTriggerSequence() == null ? 0 : execution.getTriggerSequence()));
            return execution;
        });
    }

    @Test
    void unknownTrueEstablishesBaselineWithoutExecution() throws Exception {
        RuleTriggerClaim claim = claim(29);

        assertNull(claim);
        assertEquals(RuleConditionState.TRUE, runtime.getConditionState());
        assertEquals("29", runtime.getLastObservedValue());
        assertEquals(3L, rule.getVersion());
        verify(executionRepository, never()).saveAndFlush(any());
    }

    @Test
    void unknownFalseThenFalseTrueCreatesOneDeterministicClaim() throws Exception {
        assertNull(claim(26));
        assertEquals(RuleConditionState.FALSE, runtime.getConditionState());

        RuleTriggerClaim claim = claim(29);

        assertNotNull(claim);
        assertEquals(1L, claim.triggerSequence());
        assertEquals("rule:7:1", claim.idempotencyKey());
        assertEquals(RuleConditionState.TRUE, runtime.getConditionState());
        assertEquals(1L, runtime.getTriggerSequence());
        assertEquals(3L, rule.getVersion());
        verify(executionRepository).saveAndFlush(any(RuleExecution.class));
    }

    @Test
    void trueSamplesDoNotSpamAndResetThresholdRearms() throws Exception {
        runtime.setConditionState(RuleConditionState.TRUE);

        assertNull(claim(28.2));
        assertNull(claim(27.5));
        assertEquals(RuleConditionState.TRUE, runtime.getConditionState());
        assertNull(claim(27.0));
        assertEquals(RuleConditionState.FALSE, runtime.getConditionState());
        assertNotNull(claim(28.5));
        assertEquals(1L, runtime.getTriggerSequence());
    }

    @Test
    void noResetUsesPredicateFalseToRearm() throws Exception {
        rule.setResetValue(null);
        runtime.setConditionState(RuleConditionState.TRUE);

        assertNull(claim(27.9));
        assertEquals(RuleConditionState.FALSE, runtime.getConditionState());
        assertNotNull(claim(28));
    }

    @Test
    void lowerBoundUsesHigherResetThreshold() throws Exception {
        rule.setComparisonOperator(RuleComparisonOperator.LTE);
        rule.setComparisonValue("18");
        rule.setResetValue("19");
        runtime.setConditionState(RuleConditionState.FALSE);

        assertNotNull(claim(17));
        assertNull(claim(18));
        assertNull(claim(19));
        assertEquals(RuleConditionState.FALSE, runtime.getConditionState());
    }

    @Test
    void strictGreaterAndLessOperatorsUseTheExpectedEdges() throws Exception {
        rule.setComparisonOperator(RuleComparisonOperator.GT);
        rule.setComparisonValue("28");
        rule.setResetValue(null);
        assertNull(claim(28));
        assertNotNull(claim(28.1));

        runtime.setConditionState(RuleConditionState.FALSE);
        rule.setComparisonOperator(RuleComparisonOperator.LT);
        rule.setComparisonValue("18");
        assertNull(claim(18));
        assertNotNull(claim(17.9));
    }

    @Test
    void malformedTelemetryIsIgnoredWithoutChangingRuntime() throws Exception {
        JsonNode missing = objectMapper.readTree("{\"humidity\":45}");
        assertNull(evaluator.claimIfRisingEdge(7L, event, missing));
        assertEquals(RuleConditionState.UNKNOWN, runtime.getConditionState());

        JsonNode textual = objectMapper.readTree("{\"temperature\":\"abc\"}");
        assertNull(evaluator.claimIfRisingEdge(7L, event, textual));
        assertEquals(RuleConditionState.UNKNOWN, runtime.getConditionState());
        verify(executionRepository, never()).saveAndFlush(any());
    }

    @Test
    void cooldownSuppressesOnlyTheNewRisingEdge() throws Exception {
        rule.setCooldownSeconds(60);
        runtime.setConditionState(RuleConditionState.FALSE);
        runtime.setLastTriggeredAt(Instant.now());

        assertNull(claim(29));
        assertEquals(RuleConditionState.TRUE, runtime.getConditionState());
        org.mockito.ArgumentCaptor<RuleExecution> captor = org.mockito.ArgumentCaptor.forClass(RuleExecution.class);
        verify(executionRepository, atLeastOnce()).saveAndFlush(captor.capture());
        assertEquals(RuleExecutionStatus.SKIPPED, captor.getValue().getStatus());
    }

    @Test
    void conditionFalseConsumesTelemetryEdgeWithoutDispatch() throws Exception {
        assertNull(claim(26));
        rule.setConditionTree("{\"type\":\"PREDICATE\",\"sourceType\":\"TELEMETRY\","
                + "\"sourceDeviceId\":11,\"field\":\"humidity\","
                + "\"operator\":\"GTE\",\"value\":60}");
        when(conditionEvaluationService.evaluate(any(Rule.class), org.mockito.ArgumentMatchers.isNull(),
                any(TelemetryCommittedEvent.class)))
                .thenReturn(new RuleConditionEvaluationService.Evaluation(
                        RuleConditionEvaluationService.ConditionResult.FALSE,
                        "{\"conditionResult\":\"FALSE\",\"evaluatedLeaves\":[]}",
                        "CONDITIONS_NOT_MET", false));

        assertNull(claim(29));
        org.mockito.ArgumentCaptor<RuleExecution> captor = org.mockito.ArgumentCaptor.forClass(RuleExecution.class);
        verify(executionRepository).saveAndFlush(captor.capture());
        assertEquals(RuleExecutionStatus.SKIPPED, captor.getValue().getStatus());
        assertEquals("CONDITIONS_NOT_MET", captor.getValue().getFailureCode());
        verify(coordinator, never()).dispatch(any(RuleTriggerClaim.class));
    }

    @Test
    void conditionTrueKeepsTelemetryClaimPath() throws Exception {
        assertNull(claim(26));
        rule.setConditionTree("{\"type\":\"PREDICATE\",\"sourceType\":\"TELEMETRY\","
                + "\"sourceDeviceId\":11,\"field\":\"humidity\","
                + "\"operator\":\"GTE\",\"value\":60}");
        when(conditionEvaluationService.evaluate(any(Rule.class), org.mockito.ArgumentMatchers.isNull(),
                any(TelemetryCommittedEvent.class)))
                .thenReturn(new RuleConditionEvaluationService.Evaluation(
                        RuleConditionEvaluationService.ConditionResult.TRUE,
                        "{\"conditionResult\":\"TRUE\",\"evaluatedLeaves\":[]}", null, false));
        when(conditionEvaluationService.mergeIntoTriggerSnapshot(any(String.class), any(String.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));

        assertNotNull(claim(29));
        org.mockito.ArgumentCaptor<RuleExecution> captor = org.mockito.ArgumentCaptor.forClass(RuleExecution.class);
        verify(executionRepository).saveAndFlush(captor.capture());
        assertEquals(RuleExecutionStatus.CLAIMED, captor.getValue().getStatus());
    }

    @Test
    void configurationVersionMismatchEstablishesFreshBaseline() throws Exception {
        runtime.setConditionState(RuleConditionState.FALSE);
        runtime.setConfigurationVersion(2L);

        assertNull(claim(29));
        assertEquals(RuleConditionState.TRUE, runtime.getConditionState());
        assertEquals(3L, runtime.getConfigurationVersion());
        verify(executionRepository, never()).saveAndFlush(any());
    }

    @Test
    void repeatedEvaluationOfTheSameEdgeCannotClaimTwice() throws Exception {
        runtime.setConditionState(RuleConditionState.FALSE);

        assertNotNull(claim(29));
        assertNull(claim(29));
        assertEquals(1L, runtime.getTriggerSequence());
        verify(executionRepository).saveAndFlush(any(RuleExecution.class));
    }

    private RuleTriggerClaim claim(double temperature) throws Exception {
        return evaluator.claimIfRisingEdge(7L, event,
                objectMapper.readTree("{\"temperature\":" + temperature + "}"));
    }
}
