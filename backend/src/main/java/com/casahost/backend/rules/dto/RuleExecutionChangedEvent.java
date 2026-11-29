package com.casahost.backend.rules.dto;

import com.casahost.backend.rules.entity.RuleExecutionStatus;
import com.casahost.backend.rules.entity.RuleTriggerType;
import com.fasterxml.jackson.databind.JsonNode;
import lombok.Builder;
import lombok.Value;

import java.time.Instant;

/** Owner-safe snapshot of a durable RuleExecution transition. */
@Value
@Builder
public class RuleExecutionChangedEvent {
    Long ruleExecutionId;
    Long ruleId;
    String ruleName;
    Long propertyId;
    RuleTriggerType triggerType;
    Instant triggeredAt;
    JsonNode triggerSnapshot;
    RuleExecutionStatus status;
    Long sceneExecutionId;
    String failureCode;
    String failureMessage;
    Instant startedAt;
    Instant completedAt;
    Instant createdAt;
    Instant updatedAt;
    Long triggerSequence;
}
