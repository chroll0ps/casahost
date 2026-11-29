package com.casahost.backend.recommendations.entity;

/** Versioned learning semantics; inactivity is never an implicit negative. */
public enum RecommendationFeedbackExplicitLabel {
    POSITIVE,
    NEGATIVE,
    UNLABELED
}
