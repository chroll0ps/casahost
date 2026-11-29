package com.casahost.backend.recommendations.dto;

import com.casahost.backend.recommendations.entity.RecommendationStatus;
import com.casahost.backend.recommendations.entity.RecommendationType;

import java.time.Instant;
import java.util.Map;

/** Owner-safe projection. It contains recommendation evidence, never ML credentials or raw payloads. */
public record RecommendationResponse(
        Long id,
        RecommendationType type,
        String titleKey,
        Long deviceId,
        Long roomId,
        String capability,
        String normalizedAction,
        String normalizedValue,
        String suggestedLocalTime,
        Map<String, Object> explanation,
        RecommendationStatus status,
        Instant generatedAt,
        Instant expiresAt,
        Instant acceptedAt,
        Instant dismissedAt,
        Long scheduleId) {
}
