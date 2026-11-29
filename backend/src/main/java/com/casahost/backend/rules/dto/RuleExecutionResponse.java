package com.casahost.backend.rules.dto;

import com.casahost.backend.rules.entity.RuleExecutionStatus;
import com.casahost.backend.rules.entity.RuleTriggerType;
import com.fasterxml.jackson.databind.JsonNode;
import lombok.Builder;
import lombok.Value;

import java.time.Instant;

/**
 * Owner-safe durable Rule execution history item.  Claim/lease and causal
 * implementation fields intentionally do not appear in this contract.
 */
@Value
@Builder
public class RuleExecutionResponse {
    Long id;
    Long ruleId;
    String ruleName;
    String ruleIconKey;
    Long propertyId;
    String propertyName;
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
