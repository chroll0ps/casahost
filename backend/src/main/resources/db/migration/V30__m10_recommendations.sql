-- M10-R9: authoritative, property-scoped recommendation lifecycle.
-- ML responses are advisory input; no device execution is persisted here.
CREATE TABLE recommendations (
    id BIGSERIAL PRIMARY KEY,
    property_id BIGINT NOT NULL REFERENCES housings(id) ON DELETE CASCADE,
    recommendation_key VARCHAR(128) NOT NULL,
    recommendation_type VARCHAR(40) NOT NULL,
    source_type VARCHAR(80) NOT NULL,
    source_model_family VARCHAR(100) NOT NULL,
    source_model_version VARCHAR(120) NOT NULL,
    source_feature_version VARCHAR(120),
    source_decision_policy_version VARCHAR(120),
    device_id BIGINT REFERENCES controllable_devices(id) ON DELETE SET NULL,
    room_id BIGINT REFERENCES rooms(id) ON DELETE SET NULL,
    capability VARCHAR(80),
    normalized_action VARCHAR(80),
    normalized_value VARCHAR(255),
    suggested_local_time VARCHAR(32),
    title_key VARCHAR(120) NOT NULL,
    structured_explanation TEXT NOT NULL DEFAULT '{}',
    status VARCHAR(20) NOT NULL,
    generated_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ,
    presented_at TIMESTAMPTZ,
    accepted_at TIMESTAMPTZ,
    dismissed_at TIMESTAMPTZ,
    ignored_at TIMESTAMPTZ,
    schedule_id BIGINT REFERENCES schedules(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    version BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT ck_recommendation_type CHECK (recommendation_type IN ('SCHEDULE_OPPORTUNITY')),
    CONSTRAINT ck_recommendation_status CHECK (status IN ('GENERATED', 'PRESENTED', 'ACCEPTED', 'DISMISSED', 'EXPIRED', 'SUPERSEDED', 'IGNORED')),
    CONSTRAINT ck_recommendation_key_nonblank CHECK (length(trim(recommendation_key)) > 0),
    CONSTRAINT ck_recommendation_explanation_json CHECK (structured_explanation IS NOT NULL)
);

CREATE UNIQUE INDEX uk_recommendation_active_semantic
    ON recommendations(property_id, recommendation_type, recommendation_key)
    WHERE status IN ('GENERATED', 'PRESENTED');
CREATE INDEX idx_recommendations_property_status_generated
    ON recommendations(property_id, status, generated_at DESC);
CREATE INDEX idx_recommendations_property_type
    ON recommendations(property_id, recommendation_type, generated_at DESC);
CREATE INDEX idx_recommendations_schedule
    ON recommendations(schedule_id);
