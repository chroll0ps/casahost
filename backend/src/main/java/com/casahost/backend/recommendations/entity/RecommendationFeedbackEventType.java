package com.casahost.backend.recommendations.entity;

/** Immutable facts about what happened to an Owner recommendation. */
public enum RecommendationFeedbackEventType {
    PRESENTED,
    ACCEPTED,
    DISMISSED,
    EXPIRED,
    SUPERSEDED,
    IGNORED;

    public RecommendationFeedbackExplicitLabel explicitLabel() {
        return switch (this) {
            case ACCEPTED -> RecommendationFeedbackExplicitLabel.POSITIVE;
            case DISMISSED -> RecommendationFeedbackExplicitLabel.NEGATIVE;
            case PRESENTED, EXPIRED, SUPERSEDED, IGNORED -> RecommendationFeedbackExplicitLabel.UNLABELED;
        };
    }
}
