package com.casahost.backend.ai;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Versioned, bounded semantic hints sent to the language planner.  This is
 * deliberately a hint contract: it carries no authorization decision,
 * database identifier, secret, or execution result.
 */
public record AssistantSemanticContextV1(
        String propertyReference,
        String roomReference,
        List<String> resultSet,
        List<String> resolvedResources,
        String intent,
        String operation,
        String capability,
        String parameter,
        String scheduleReference,
        String sceneReference,
        String pendingPlanKind,
        String pendingPlanReference,
        String pendingConfirmationState,
        long contextVersion,
        Instant expiresAt) {

    public AssistantSemanticContextV1 {
        propertyReference = bound(propertyReference, 160);
        roomReference = bound(roomReference, 160);
        operation = bound(operation, 64);
        intent = bound(intent, 64);
        capability = bound(capability, 64);
        parameter = bound(parameter, 80);
        scheduleReference = bound(scheduleReference, 160);
        sceneReference = bound(sceneReference, 160);
        pendingPlanKind = bound(pendingPlanKind, 32);
        pendingPlanReference = bound(pendingPlanReference, 64);
        pendingConfirmationState = bound(pendingConfirmationState, 32);
        resultSet = boundList(resultSet);
        resolvedResources = boundList(resolvedResources);
        contextVersion = Math.max(1, contextVersion);
    }

    public static AssistantSemanticContextV1 from(AssistantStructuredContext context) {
        AssistantStructuredContext value = context == null
                ? AssistantStructuredContext.empty(null) : context;
        List<String> resolved = new ArrayList<>();
        if (value.lastRoomReference() != null) resolved.add("room:" + value.lastRoomReference());
        if (value.lastDeviceReference() != null) resolved.add("device:" + value.lastDeviceReference());
        return new AssistantSemanticContextV1(
                value.lastPropertyReference(), value.lastRoomReference(), value.lastResultSet(),
                resolved, value.lastIntent(), value.lastOperation(), value.lastCapability(), value.lastParameter(),
                value.lastScheduleReference(), value.lastSceneReference(), value.pendingKind(), value.pendingProposalId(),
                value.pendingConfirmationState(), value.contextVersion(), value.expiresAt());
    }

    /** Provider-safe allowlisted map; no raw context JSON is forwarded. */
    public Map<String, String> toHints() {
        java.util.LinkedHashMap<String, String> hints = new java.util.LinkedHashMap<>();
        put(hints, "semantic_context_contract", "assistant-semantic-context-v3");
        put(hints, "semantic_context_version", String.valueOf(contextVersion));
        put(hints, "last_property_reference", propertyReference);
        put(hints, "last_room_reference", roomReference);
        put(hints, "last_result_set", String.join(" | ", resultSet));
        put(hints, "last_resolved_resources", String.join(" | ", resolvedResources));
        put(hints, "last_intent", intent);
        put(hints, "last_operation", operation);
        put(hints, "last_capability", capability);
        put(hints, "last_parameter", parameter);
        put(hints, "last_schedule_reference", scheduleReference);
        put(hints, "last_scene_reference", sceneReference);
        put(hints, "pending_kind", pendingPlanKind);
        put(hints, "pending_proposal_id", pendingPlanReference);
        put(hints, "pending_confirmation_state", pendingConfirmationState);
        if (expiresAt != null) put(hints, "context_expires_at", expiresAt.toString());
        return Map.copyOf(hints);
    }

    private static List<String> boundList(List<String> source) {
        if (source == null) return List.of();
        return source.stream().filter(v -> v != null && !v.isBlank())
                .map(v -> bound(v, 160)).limit(20).toList();
    }

    private static void put(Map<String, String> map, String key, String value) {
        if (value != null && !value.isBlank()) map.put(key, value);
    }

    private static String bound(String value, int max) {
        if (value == null) return null;
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed.substring(0, Math.min(max, trimmed.length()));
    }
}
