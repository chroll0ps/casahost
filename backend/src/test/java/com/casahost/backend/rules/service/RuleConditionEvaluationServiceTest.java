package com.casahost.backend.rules.service;

import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.DeviceCapability;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.devices.entity.ValueType;
import com.casahost.backend.execution.entity.DeviceOperationalState;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.execution.repository.DeviceOperationalStateRepository;
import com.casahost.backend.rules.entity.Rule;
import com.casahost.backend.rules.entity.RuleConditionSourceType;
import com.casahost.backend.execution.event.DeviceStateCommittedEvent;
import com.casahost.backend.rules.event.TelemetryCommittedEvent;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.scenes.entity.Scene;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class RuleConditionEvaluationServiceTest {

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void evaluatesThreeValuedNestedTreeFromOneBatchSnapshot() throws Exception {
        Property property = Property.builder().id(4L).build();
        ControllableDevice sensor = ControllableDevice.builder().id(11L).propertyId(4L)
                .deviceType(DeviceType.TEMPERATURE_SENSOR).configurationStatus(ConfigurationStatus.ACTIVE)
                .capabilities(List.of(DeviceCapability.builder().capabilityCode(CapabilityCode.READ_TEMPERATURE)
                        .valueType(ValueType.NUMERIC).build())).build();
        DeviceOperationalState state = DeviceOperationalState.builder().controllableDeviceId(11L)
                .latestTelemetry("{\"telemetry\":{\"temperature\":30}}").build();
        ControllableDeviceRepository devices = mock(ControllableDeviceRepository.class);
        DeviceOperationalStateRepository operationalStates = mock(DeviceOperationalStateRepository.class);
        when(devices.findAllById(anyCollection())).thenReturn(List.of(sensor));
        when(operationalStates.findByControllableDeviceIdIn(List.of(11L))).thenReturn(List.of(state));

        Rule rule = Rule.builder().id(7L).property(property).scene(Scene.builder().id(8L).property(property).build())
                .sourceDevice(sensor).conditionTree("""
                        {\"type\":\"AND\",\"children\":[
                          {\"type\":\"PREDICATE\",\"sourceType\":\"TELEMETRY\",\"sourceDeviceId\":11,
                           \"field\":\"temperature\",\"operator\":\"GTE\",\"value\":28},
                          {\"type\":\"PREDICATE\",\"sourceType\":\"TELEMETRY\",\"sourceDeviceId\":11,
                           \"field\":\"humidity\",\"operator\":\"GTE\",\"value\":60}
                        ]}
                        """).build();
        var service = new RuleConditionEvaluationService(objectMapper,
                new RuleConditionTreeValidator(objectMapper), devices, operationalStates);

        var result = service.evaluate(rule, null,
                new TelemetryCommittedEvent(4L, 11L, "sensor-11",
                        "{\"telemetry\":{\"temperature\":30}}", Instant.now()));

        assertEquals(RuleConditionEvaluationService.ConditionResult.UNKNOWN, result.result());
        assertEquals("CONDITION_VALUE_UNAVAILABLE", result.failureCode());
        assertEquals(RuleConditionSourceType.TELEMETRY.name(),
                objectMapper.readTree(result.snapshotJson()).at("/evaluatedLeaves/0/sourceType").asText());
    }

    @Test
    void evaluatesAndOrNotUsingAllLoadedLeaves() throws Exception {
        Property property = Property.builder().id(4L).build();
        ControllableDevice sensor = ControllableDevice.builder().id(11L).propertyId(4L)
                .deviceType(DeviceType.TEMPERATURE_SENSOR).configurationStatus(ConfigurationStatus.ACTIVE)
                .capabilities(List.of(
                        DeviceCapability.builder().capabilityCode(CapabilityCode.READ_TEMPERATURE)
                                .valueType(ValueType.NUMERIC).build(),
                        DeviceCapability.builder().capabilityCode(CapabilityCode.READ_HUMIDITY)
                                .valueType(ValueType.NUMERIC).build())).build();
        ControllableDevice light = ControllableDevice.builder().id(13L).propertyId(4L)
                .deviceType(DeviceType.LIGHT).configurationStatus(ConfigurationStatus.ACTIVE).build();
        ControllableDeviceRepository devices = mock(ControllableDeviceRepository.class);
        DeviceOperationalStateRepository states = mock(DeviceOperationalStateRepository.class);
        when(devices.findAllById(anyCollection())).thenReturn(List.of(sensor, light));
        when(states.findByControllableDeviceIdIn(anyList())).thenReturn(List.of(
                DeviceOperationalState.builder().controllableDeviceId(11L)
                        .latestTelemetry("{\"telemetry\":{\"temperature\":30,\"humidity\":70}}").build(),
                DeviceOperationalState.builder().controllableDeviceId(13L)
                        .statePayload("{\"state\":{\"power\":\"OFF\"}}").build()));
        Rule rule = Rule.builder().id(7L).property(property)
                .scene(Scene.builder().id(8L).property(property).build()).sourceDevice(sensor)
                .conditionTree("""
                        {"type":"OR","children":[
                          {"type":"AND","children":[
                            {"type":"PREDICATE","sourceType":"TELEMETRY","sourceDeviceId":11,"field":"temperature","operator":"GTE","value":28},
                            {"type":"PREDICATE","sourceType":"TELEMETRY","sourceDeviceId":11,"field":"humidity","operator":"GTE","value":60}
                          ]},
                          {"type":"NOT","child":{"type":"PREDICATE","sourceType":"DEVICE_STATE","sourceDeviceId":13,"field":"power","operator":"EQ","value":"ON"}}
                        ]}
                        """).build();

        var result = new RuleConditionEvaluationService(objectMapper,
                new RuleConditionTreeValidator(objectMapper), devices, states).evaluate(rule, null,
                new TelemetryCommittedEvent(4L, 11L, "sensor-11",
                        "{\"telemetry\":{\"temperature\":30,\"humidity\":70}}", Instant.now()));

        assertEquals(RuleConditionEvaluationService.ConditionResult.TRUE, result.result());
        assertEquals(3, objectMapper.readTree(result.snapshotJson()).at("/evaluatedLeaves").size());
    }

    @Test
    void usesTriggerStateSnapshotAndDoesNotFallbackForMissingField() throws Exception {
        Property property = Property.builder().id(4L).build();
        ControllableDevice light = ControllableDevice.builder().id(13L).propertyId(4L)
                .deviceType(DeviceType.LIGHT).configurationStatus(ConfigurationStatus.ACTIVE).build();
        ControllableDeviceRepository devices = mock(ControllableDeviceRepository.class);
        DeviceOperationalStateRepository states = mock(DeviceOperationalStateRepository.class);
        when(devices.findAllById(anyCollection())).thenReturn(List.of(light));
        when(states.findByControllableDeviceIdIn(anyList())).thenReturn(List.of(
                DeviceOperationalState.builder().controllableDeviceId(13L)
                        .statePayload("{\"state\":{\"power\":\"ON\",\"brightness\":90}}").build()));
        Rule rule = Rule.builder().id(7L).property(property)
                .scene(Scene.builder().id(8L).property(property).build()).sourceDevice(light)
                .conditionTree("{\"type\":\"PREDICATE\",\"sourceType\":\"DEVICE_STATE\",\"sourceDeviceId\":13,\"field\":\"power\",\"operator\":\"EQ\",\"value\":\"OFF\"}")
                .build();
        DeviceStateCommittedEvent event = new DeviceStateCommittedEvent(4L, 2L, 13L, "light-13", null, "ctrl",
                "{\"power\":\"ON\"}", "{\"power\":\"OFF\"}", 2L, true,
                "{\"state\":{\"power\":\"OFF\"}}", Instant.now());

        var result = new RuleConditionEvaluationService(objectMapper,
                new RuleConditionTreeValidator(objectMapper), devices, states).evaluate(rule, event, null);

        assertEquals(RuleConditionEvaluationService.ConditionResult.TRUE, result.result());
        rule.setConditionTree("{\"type\":\"PREDICATE\",\"sourceType\":\"DEVICE_STATE\",\"sourceDeviceId\":13,\"field\":\"brightness\",\"operator\":\"GTE\",\"value\":80}");
        var missing = new RuleConditionEvaluationService(objectMapper,
                new RuleConditionTreeValidator(objectMapper), devices, states).evaluate(rule, event, null);
        assertEquals(RuleConditionEvaluationService.ConditionResult.UNKNOWN, missing.result());
        assertFalse(missing.satisfied());
    }

    @Test
    void corruptStoredTreeFailsClosed() throws Exception {
        Property property = Property.builder().id(4L).build();
        Rule rule = Rule.builder().id(7L).property(property)
                .scene(Scene.builder().id(8L).property(property).build())
                .conditionTree("{\"type\":\"PREDICATE\",\"unknown\":true}").build();
        var result = new RuleConditionEvaluationService(objectMapper,
                new RuleConditionTreeValidator(objectMapper), mock(ControllableDeviceRepository.class),
                mock(DeviceOperationalStateRepository.class)).evaluate(rule, null, null);

        assertEquals(RuleConditionEvaluationService.ConditionResult.UNKNOWN, result.result());
        assertEquals("CONDITION_CONFIGURATION_INVALID", result.failureCode());
        assertFalse(result.satisfied());
    }
}
