package com.casahost.backend.rules.dto;

import com.casahost.backend.rules.entity.RuleComparisonOperator;
import com.casahost.backend.rules.entity.RuleTriggerType;
import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class CreateRuleRequest {

    @NotNull
    private Long propertyId;

    @NotNull
    private Long sceneId;

    @NotNull
    private Long sourceDeviceId;

    @NotBlank
    @Size(max = 120)
    private String name;

    @Size(max = 1000)
    private String description;

    @Size(max = 50)
    private String iconKey;

    private Boolean enabled = Boolean.TRUE;

    @NotNull
    private RuleTriggerType triggerType;

    @NotBlank
    @Size(max = 50)
    private String sourceField;

    @NotNull
    private RuleComparisonOperator comparisonOperator;

    @NotNull
    private JsonNode comparisonValue;

    @JsonAlias({"resetThreshold", "reset_value"})
    private JsonNode resetValue;

    /** Optional strict AND/OR/NOT/PREDICATE condition tree. */
    private JsonNode conditionTree;

    @Min(0)
    @Max(604800)
    private Integer cooldownSeconds = 0;

    /** Source-compatible constructor retained for existing callers/tests. */
    public CreateRuleRequest(Long propertyId, Long sceneId, Long sourceDeviceId, String name,
                             String description, String iconKey, Boolean enabled, RuleTriggerType triggerType,
                             String sourceField, RuleComparisonOperator comparisonOperator,
                             JsonNode comparisonValue, JsonNode resetValue, Integer cooldownSeconds) {
        this.propertyId = propertyId;
        this.sceneId = sceneId;
        this.sourceDeviceId = sourceDeviceId;
        this.name = name;
        this.description = description;
        this.iconKey = iconKey;
        this.enabled = enabled;
        this.triggerType = triggerType;
        this.sourceField = sourceField;
        this.comparisonOperator = comparisonOperator;
        this.comparisonValue = comparisonValue;
        this.resetValue = resetValue;
        this.cooldownSeconds = cooldownSeconds;
    }
}
