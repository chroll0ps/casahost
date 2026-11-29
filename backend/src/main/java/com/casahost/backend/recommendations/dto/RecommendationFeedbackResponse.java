package com.casahost.backend.recommendations.dto;

import com.casahost.backend.recommendations.entity.RecommendationFeedbackEventType;
import com.casahost.backend.recommendations.entity.RecommendationFeedbackExplicitLabel;

import java.time.Instant;

/** Owner-safe projection of an immutable feedback fact. */
public record RecommendationFeedbackResponse(
        Long id,
        Long recommendationId,
        RecommendationFeedbackEventType eventType,
        RecommendationFeedbackExplicitLabel explicitLabel,
        Instant occurredAt,
        Instant createdAt) {
}
