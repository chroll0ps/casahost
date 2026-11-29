package com.casahost.backend.ai;

import com.casahost.backend.ml.gateway.MlContracts.AssistantContextReference;
import com.casahost.backend.ml.gateway.MlContracts.AssistantIntent;
import com.casahost.backend.ml.gateway.MlContracts.SemanticPlanResponse;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/** Sanitized, E2E-only typed trace across the semantic-plan boundaries. */
final class AssistantSemanticBoundaryTrace {
    private static final Set<String> SAFE_DIAGNOSTICS = Set.of(
            "prompt_version", "prompt_template_sha256",
            "provider_intent", "provider_operation", "provider_context_reference_kind",
            "provider_context_reference_ordinal",
            "request_current_turn_present", "request_result_set_present", "request_result_set_count",
            "request_ordinal_context_available", "request_device_action_capability_present",
            "ml_plan_intent", "ml_plan_operation", "ml_plan_context_reference_kind",
            "ml_plan_context_reference_ordinal");

    private AssistantSemanticBoundaryTrace() { }

    static Map<String, Object> build(SemanticPlanResponse response, AssistantIntent merged,
                                     AssistantStructuredContext finalContext, boolean mergeReached,
                                     String conversationId, String correlationId) {
        Map<String, Object> trace = new LinkedHashMap<>();
        trace.put("trace_version", "r15-semantic-boundary-v1");
        trace.put("correlation_id", correlationId);
        trace.put("conversation_id", conversationId);
        trace.put("provider_status", response == null ? null : response.status());
        trace.put("schema_valid", response != null && "LLM_AVAILABLE".equals(response.status())
                && response.intent() != null);
        trace.put("spring_merge_reached", mergeReached);

        Map<String, Object> diagnostics = response == null ? null : response.safeProviderDiagnostics();
        if (diagnostics != null) {
            for (String key : SAFE_DIAGNOSTICS) {
                Object value = safeDiagnosticValue(key, diagnostics.get(key));
                if (value != null || diagnostics.containsKey(key)) trace.put(key, value);
            }
        }
        AssistantIntent gatewayPlan = response == null ? null : response.intent();
        putIntent(trace, "spring_gateway", gatewayPlan);
        putIntent(trace, "spring_merged", merged);
        trace.put("spring_merged_device_reference", merged == null ? null : bounded(merged.deviceReference(), 160));
        trace.put("spring_merged_room_reference", merged == null ? null : bounded(merged.roomReference(), 160));
        trace.put("spring_merged_needs_clarification", merged == null ? null : merged.needsClarification());
        if (finalContext != null) {
            trace.put("spring_final_context_intent", finalContext.lastIntent());
            trace.put("spring_final_context_operation", finalContext.lastOperation());
            trace.put("spring_final_context_device_reference", finalContext.lastDeviceReference());
            trace.put("spring_final_context_room_reference", finalContext.lastRoomReference());
            trace.put("spring_final_context_reference_kind", null);
            trace.put("spring_final_context_reference_ordinal", null);
        } else {
            trace.put("spring_final_context_intent", null);
            trace.put("spring_final_context_operation", null);
            trace.put("spring_final_context_device_reference", null);
            trace.put("spring_final_context_room_reference", null);
            trace.put("spring_final_context_reference_kind", null);
            trace.put("spring_final_context_reference_ordinal", null);
        }
        return trace;
    }

    private static void putIntent(Map<String, Object> trace, String prefix, AssistantIntent intent) {
        trace.put(prefix + "_intent", intent == null ? null : bounded(intent.intent(), 64));
        trace.put(prefix + "_operation", intent == null ? null : bounded(intent.requestedAction(), 64));
        AssistantContextReference reference = intent == null ? null : intent.contextReference();
        trace.put(prefix + "_reference_kind", reference == null ? null : bounded(reference.kind(), 64));
        trace.put(prefix + "_reference_ordinal", reference == null ? null : reference.ordinal());
    }

    private static Object safeDiagnosticValue(String key, Object value) {
        if (value == null) return null;
        if (key.endsWith("_ordinal")) {
            if (!(value instanceof Number number)) return null;
            int ordinal = number.intValue();
            return ordinal >= 1 && ordinal <= 20 ? ordinal : null;
        }
        if (key.endsWith("_count")) {
            if (!(value instanceof Number number)) return null;
            int count = number.intValue();
            return count >= 0 && count <= 20 ? count : null;
        }
        if (key.startsWith("request_")) return value instanceof Boolean ? value : null;
        if (!(value instanceof String string) || string.length() > 128) return null;
        if ("prompt_template_sha256".equals(key) && !string.matches("[a-f0-9]{64}")) return null;
        return string;
    }

    private static String bounded(String value, int maxLength) {
        return value == null ? null : value.substring(0, Math.min(value.length(), maxLength));
    }
}
