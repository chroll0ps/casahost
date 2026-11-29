package com.casahost.backend.ai;

import com.casahost.backend.ml.gateway.MlContracts.AssistantContextReference;
import com.casahost.backend.ml.gateway.MlContracts.AssistantIntent;
import com.casahost.backend.ml.gateway.MlContracts.SemanticPlanResponse;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AssistantSemanticBoundaryTraceTest {
    @Test
    void keepsProviderMlGatewayAndMergedOrdinalFieldsDistinctAndOwnerSafe() throws Exception {
        AssistantIntent providerPlan = new AssistantIntent(
                "DEVICE_ACTION_REQUEST", "FRENCH", "FRENCH", null, null, null,
                "TURN_OFF", null, null, List.of(), false, null,
                "CONFIRMATION_REQUIRED", false, null,
                new AssistantContextReference("LAST_RESULT_ITEM", null, 3), null);
        Map<String, Object> safeDiagnostics = Map.ofEntries(
                Map.entry("provider_intent", "DEVICE_ACTION_REQUEST"),
                Map.entry("provider_operation", "TURN_OFF"),
                Map.entry("provider_context_reference_kind", "LAST_RESULT_ITEM"),
                Map.entry("provider_context_reference_ordinal", 3),
                Map.entry("ml_plan_intent", "DEVICE_ACTION_REQUEST"),
                Map.entry("ml_plan_operation", "TURN_OFF"),
                Map.entry("ml_plan_context_reference_kind", "LAST_RESULT_ITEM"),
                Map.entry("ml_plan_context_reference_ordinal", 3),
                Map.entry("prompt_version", "casahost-classifier-v9"),
                Map.entry("prompt_template_sha256", "a".repeat(64)),
                Map.entry("request_current_turn_present", true),
                Map.entry("request_result_set_present", true),
                Map.entry("request_result_set_count", 5),
                Map.entry("request_ordinal_context_available", true),
                Map.entry("request_device_action_capability_present", true));
        SemanticPlanResponse response = new SemanticPlanResponse(
                "assistant_semantic_plan_v1", "5", "LLM_AVAILABLE", providerPlan,
                "hosted_openai_compatible", "qwen/qwen3.8-27b", null,
                "FIRST_PASS_RESOLVED", List.of(), safeDiagnostics);
        AssistantStructuredContext before = AssistantStructuredContext.empty(5L)
                .withIntent(new AssistantIntent("DEVICE_QUERY", "FRENCH", "FRENCH", "E2E Bedroom A",
                        null, null, null, null, null, List.of(), false, null,
                        "NO_CONFIRMATION_REQUIRED", false, null), 5L)
                .withResultSet(List.of("E2E AC A", "E2E Curtain A", "E2E Light A", "E2E Light B",
                        "E2E Office Light A"), 5L);
        AssistantIntent merged = before.resolveFollowUp(providerPlan);
        AssistantStructuredContext after = before.withIntent(merged, 5L);

        Map<String, Object> trace = AssistantSemanticBoundaryTrace.build(
                response, merged, after, true, "conversation-safe", "correlation-safe");

        assertEquals("DEVICE_ACTION_REQUEST", trace.get("provider_intent"));
        assertEquals("TURN_OFF", trace.get("provider_operation"));
        assertEquals("LAST_RESULT_ITEM", trace.get("provider_context_reference_kind"));
        assertEquals(3, trace.get("provider_context_reference_ordinal"));
        assertEquals("DEVICE_ACTION_REQUEST", trace.get("ml_plan_intent"));
        assertEquals("DEVICE_ACTION_REQUEST", trace.get("spring_gateway_intent"));
        assertEquals("TURN_OFF", trace.get("spring_gateway_operation"));
        assertEquals("LAST_RESULT_ITEM", trace.get("spring_gateway_reference_kind"));
        assertEquals(3, trace.get("spring_gateway_reference_ordinal"));
        assertEquals("DEVICE_ACTION_REQUEST", trace.get("spring_merged_intent"));
        assertEquals("TURN_OFF", trace.get("spring_merged_operation"));
        assertEquals("E2E Light A", trace.get("spring_merged_device_reference"));
        assertFalse((Boolean) trace.get("spring_merged_needs_clarification"));
        assertEquals("DEVICE_ACTION_REQUEST", trace.get("spring_final_context_intent"));
        assertTrue((Boolean) trace.get("spring_merge_reached"));

        String serialized = new ObjectMapper().writeValueAsString(trace);
        assertFalse(serialized.contains("secret"));
        assertFalse(serialized.contains("reasoning"));
        assertFalse(serialized.contains("Authorization"));
    }
}
