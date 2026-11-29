package com.casahost.backend.ai;

import com.casahost.backend.recommendations.dto.RecommendationResponse;
import com.casahost.backend.recommendations.entity.RecommendationStatus;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Deterministic, owner-safe explanation evidence composer.  It receives an
 * already authorized recommendation projection and never calls an ML model,
 * feedback mutation, schedule mutation, or operational execution endpoint.
 */
@Service
public class RecommendationExplanationService {
    public static final String POLICY_VERSION = "recommendation_explanation_policy_v1";

    public AssistantToolDtos.RecommendationExplanationEvidence compose(
            String reference, RecommendationResponse item, String deviceName, String roomName) {
        Map<String, Object> source = item.explanation() == null ? Map.of() : item.explanation();
        List<String> factors = new ArrayList<>();
        Integer days = number(source.get("observed_on_n_days"));
        Integer occurrences = number(source.get("recent_occurrences"));
        String localTime = text(source.get("usually_around_local_time"));
        if (days != null && days >= 2) factors.add("multiple_days");
        if (localTime != null && !localTime.isBlank()) factors.add("similar_time");
        if (Boolean.TRUE.equals(source.get("routine_persistence")) || "true".equalsIgnoreCase(String.valueOf(source.get("routine_persistence")))) factors.add("repeated_behavior");
        String existing = source.containsKey("equivalent_schedule_exists")
                ? (Boolean.TRUE.equals(source.get("equivalent_schedule_exists")) ? "EXISTS" : "NONE")
                : "UNKNOWN";
        if ("NONE".equals(existing)) factors.add("no_equivalent_schedule");
        String action = item.normalizedAction() == null ? "a repeated action"
                : item.normalizedAction().toLowerCase(Locale.ROOT).replace('_', ' ');
        String safeDevice = deviceName == null || deviceName.isBlank() ? "the device" : deviceName;
        String summary = "the " + action + " of " + safeDevice
                + (roomName == null || roomName.isBlank() ? "" : " in " + roomName);
        List<String> limitations = new ArrayList<>();
        if (days == null && occurrences == null) limitations.add("INSUFFICIENT_HISTORY");
        RecommendationStatus status = item.status();
        String outcome = status == null ? "UNKNOWN" : status.name();
        String readiness = status == RecommendationStatus.GENERATED || status == RecommendationStatus.PRESENTED ? "READY" : "UNKNOWN";
        return new AssistantToolDtos.RecommendationExplanationEvidence(
                reference,
                item.type() == null ? "UNKNOWN" : item.type().name(),
                "OBSERVED_BEHAVIOR",
                summary,
                localTime,
                days,
                occurrences,
                existing,
                outcome,
                readiness,
                "RECORDED_LOCAL_TIME",
                List.copyOf(factors),
                List.copyOf(limitations),
                "AUTHORITATIVE_RECOMMENDATION",
                item.generatedAt() == null ? Instant.now() : item.generatedAt());
    }

    private Integer number(Object value) {
        if (value instanceof Number number) {
            long candidate = number.longValue();
            return candidate >= 0 && candidate <= Integer.MAX_VALUE ? (int) candidate : null;
        }
        return null;
    }

    private String text(Object value) {
        if (value == null) return null;
        String safe = String.valueOf(value);
        return safe.substring(0, Math.min(80, safe.length()));
    }
}
