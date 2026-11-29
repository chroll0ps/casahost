package com.casahost.backend.rules.dto;

import com.casahost.backend.rules.entity.RuleComparisonOperator;
import com.casahost.backend.rules.entity.RuleTriggerType;
import com.casahost.backend.rules.entity.RuleValueType;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import lombok.Builder;
import lombok.Value;

import java.time.Instant;

@Value
@Builder
public class RuleDetailResponse {
    Long id;
    Long propertyId;
    String propertyName;
    Long sceneId;
    String sceneName;
    String sceneIconKey;
    Long sourceDeviceId;
    String sourceDeviceKey;
    String sourceDeviceName;
    String name;
    String description;
    String iconKey;
    boolean enabled;
    RuleTriggerType triggerType;
    String sourceField;
    RuleComparisonOperator comparisonOperator;
    JsonNode comparisonValue;
    JsonNode resetValue;
    @JsonInclude(JsonInclude.Include.ALWAYS)
    JsonNode conditionTree;
    RuleValueType valueType;
    int cooldownSeconds;
    Long version;
    Instant createdAt;
    Instant updatedAt;
}
