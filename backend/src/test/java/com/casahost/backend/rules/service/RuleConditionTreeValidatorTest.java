package com.casahost.backend.rules.service;

import com.casahost.backend.rules.entity.RuleComparisonOperator;
import com.casahost.backend.rules.entity.RuleConditionSourceType;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class RuleConditionTreeValidatorTest {

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final RuleConditionTreeValidator validator = new RuleConditionTreeValidator(objectMapper);

    @Test
    void canonicalizesAndCollectsLeaves() throws Exception {
        JsonNode tree = objectMapper.readTree("""
                {\"type\":\"AND\",\"children\":[
                  {\"type\":\"PREDICATE\",\"sourceType\":\"TELEMETRY\",\"sourceDeviceId\":11,
                   \"field\":\"temperature\",\"operator\":\"GTE\",\"value\":28},
                  {\"type\":\"PREDICATE\",\"sourceType\":\"TELEMETRY\",\"sourceDeviceId\":12,
                   \"field\":\"gas\",\"operator\":\"LT\",\"value\":70}
                ]}
                """);

        var result = validator.validate(tree);

        assertEquals(2, result.leaves().size());
        assertEquals(RuleConditionSourceType.TELEMETRY, result.leaves().get(0).sourceType());
        assertEquals("gasLevelPercent", result.leaves().get(1).definition().canonicalField());
        assertEquals(RuleComparisonOperator.LT, result.leaves().get(1).operator());
        assertEquals("gasLevelPercent", result.canonicalTree().at("/children/1/field").asText());
    }

    @Test
    void rejectsUnknownFieldsAndInvalidGroups() throws Exception {
        JsonNode unknown = objectMapper.readTree("""
                {\"type\":\"PREDICATE\",\"sourceType\":\"TELEMETRY\",\"sourceDeviceId\":11,
                 \"field\":\"temperature\",\"operator\":\"GTE\",\"value\":28,\"extra\":true}
                """);
        assertThrows(RuntimeException.class, () -> validator.validate(unknown));

        JsonNode oneChild = objectMapper.readTree("""
                {\"type\":\"AND\",\"children\":[
                  {\"type\":\"PREDICATE\",\"sourceType\":\"TELEMETRY\",\"sourceDeviceId\":11,
                   \"field\":\"temperature\",\"operator\":\"GTE\",\"value\":28}
                ]}
                """);
        assertThrows(RuntimeException.class, () -> validator.validate(oneChild));
    }

    @Test
    void enforcesNodeAndDepthBounds() throws Exception {
        List<JsonNode> children = new ArrayList<>();
        for (int i = 0; i < 16; i++) {
            children.add(objectMapper.readTree("""
                    {\"type\":\"PREDICATE\",\"sourceType\":\"TELEMETRY\",\"sourceDeviceId\":11,
                     \"field\":\"temperature\",\"operator\":\"GTE\",\"value\":28}
                    """));
        }
        JsonNode boundary = objectMapper.createObjectNode().put("type", "AND");
        ((com.fasterxml.jackson.databind.node.ObjectNode) boundary).set("children",
                objectMapper.valueToTree(children));
        validator.validate(boundary);

        JsonNode deep = objectMapper.readTree("""
                {\"type\":\"PREDICATE\",\"sourceType\":\"TELEMETRY\",\"sourceDeviceId\":11,
                 \"field\":\"temperature\",\"operator\":\"GTE\",\"value\":28}
                """);
        for (int i = 0; i < 9; i++) {
            var wrapper = objectMapper.createObjectNode().put("type", "NOT");
            wrapper.set("child", deep);
            deep = wrapper;
        }
        JsonNode tooDeep = deep;
        assertThrows(RuntimeException.class, () -> validator.validate(tooDeep));
    }
}
