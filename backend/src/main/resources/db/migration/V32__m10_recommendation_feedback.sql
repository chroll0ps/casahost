-- M10-R11: append-only Owner feedback facts.
-- Feedback is deliberately separate from the mutable recommendation lifecycle.
CREATE TABLE recommendation_feedback_events (
    id BIGSERIAL PRIMARY KEY,
    recommendation_id BIGINT NOT NULL REFERENCES recommendations(id),
    property_id BIGINT NOT NULL REFERENCES housings(id),
    event_type VARCHAR(20) NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL,
    recommendation_type VARCHAR(40) NOT NULL,
    semantic_fingerprint VARCHAR(128) NOT NULL,
    source_model_family VARCHAR(100) NOT NULL,
    source_model_version VARCHAR(120) NOT NULL,
    source_feature_version VARCHAR(120),
    source_decision_policy_version VARCHAR(120),
    presentation_context_version VARCHAR(120),
    correlation_id VARCHAR(128),
    data_environment VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN',
    validation_mode VARCHAR(40) NOT NULL DEFAULT 'LIVE',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_recommendation_feedback_event UNIQUE (recommendation_id, event_type),
    CONSTRAINT ck_recommendation_feedback_event_type CHECK
        (event_type IN ('PRESENTED', 'ACCEPTED', 'DISMISSED', 'EXPIRED', 'SUPERSEDED', 'IGNORED')),
    CONSTRAINT ck_recommendation_feedback_type CHECK
        (recommendation_type IN ('SCHEDULE_OPPORTUNITY')),
    CONSTRAINT ck_recommendation_feedback_fingerprint CHECK (length(trim(semantic_fingerprint)) > 0),
    CONSTRAINT ck_recommendation_feedback_environment CHECK
        (data_environment IN ('PRODUCTION', 'DEVELOPMENT', 'TEST', 'SIMULATION', 'UNKNOWN')),
    CONSTRAINT ck_recommendation_feedback_validation_mode CHECK
        (length(trim(validation_mode)) > 0)
);

CREATE INDEX idx_recommendation_feedback_property_occurred
    ON recommendation_feedback_events(property_id, occurred_at DESC);
CREATE INDEX idx_recommendation_feedback_recommendation
    ON recommendation_feedback_events(recommendation_id, occurred_at ASC);
CREATE INDEX idx_recommendation_feedback_type_occurred
    ON recommendation_feedback_events(event_type, occurred_at DESC);
CREATE INDEX idx_recommendation_feedback_model_version
    ON recommendation_feedback_events(property_id, source_model_family, source_model_version, occurred_at DESC);

-- Facts are audit history: application code may append, but must never edit
-- or delete an existing feedback fact.
CREATE OR REPLACE FUNCTION reject_recommendation_feedback_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'RECOMMENDATION_FEEDBACK_APPEND_ONLY';
END;
$$;

CREATE TRIGGER trg_recommendation_feedback_append_only
    BEFORE UPDATE OR DELETE ON recommendation_feedback_events
    FOR EACH ROW EXECUTE FUNCTION reject_recommendation_feedback_mutation();
