-- M10-R10: property-scoped, append-only shadow evaluation facts.
-- Shadow rows are internal evaluation data. They never authorize or execute
-- a device action and are deliberately not exposed through Owner APIs.
CREATE TABLE ml_shadow_assignments (
    id BIGSERIAL PRIMARY KEY,
    property_id BIGINT NOT NULL REFERENCES housings(id) ON DELETE CASCADE,
    model_family VARCHAR(100) NOT NULL,
    model_component VARCHAR(80) NOT NULL,
    model_version VARCHAR(120) NOT NULL,
    feature_version VARCHAR(120),
    taxonomy_version VARCHAR(120),
    decision_policy_version VARCHAR(120),
    status VARCHAR(32) NOT NULL,
    started_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    version BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT ck_ml_shadow_assignment_status CHECK
        (status IN ('PENDING', 'SHADOW', 'PAUSED', 'QUALIFIED', 'FAILED_QUALIFICATION', 'RETIRED')),
    CONSTRAINT ck_ml_shadow_assignment_component CHECK (length(trim(model_component)) > 0),
    CONSTRAINT uk_ml_shadow_assignment_version UNIQUE
        (property_id, model_family, model_component, model_version)
);

CREATE INDEX idx_ml_shadow_assignment_property_status
    ON ml_shadow_assignments(property_id, status);

CREATE TABLE ml_shadow_predictions (
    id BIGSERIAL PRIMARY KEY,
    assignment_id BIGINT NOT NULL REFERENCES ml_shadow_assignments(id) ON DELETE CASCADE,
    property_id BIGINT NOT NULL REFERENCES housings(id) ON DELETE CASCADE,
    prediction_request_id VARCHAR(128) NOT NULL,
    correlation_id VARCHAR(128),
    observation_cutoff_utc TIMESTAMPTZ NOT NULL,
    model_family VARCHAR(100) NOT NULL,
    model_component VARCHAR(80) NOT NULL,
    model_version VARCHAR(120) NOT NULL,
    feature_version VARCHAR(120),
    taxonomy_version VARCHAR(120),
    decision_policy_version VARCHAR(120),
    predicted_device_id_pseudo VARCHAR(160),
    predicted_device_type VARCHAR(80),
    predicted_capability VARCHAR(80),
    predicted_action VARCHAR(80),
    predicted_value VARCHAR(255),
    top1_score DOUBLE PRECISION,
    prediction_decision VARCHAR(20) NOT NULL,
    abstention_reason VARCHAR(120),
    confidence_threshold DOUBLE PRECISION NOT NULL,
    supported_action_domain VARCHAR(120) NOT NULL,
    expected_minutes_until_action DOUBLE PRECISION,
    timing_source VARCHAR(80),
    generated_at TIMESTAMPTZ NOT NULL,
    reconciliation_status VARCHAR(40) NOT NULL,
    reconciled_at TIMESTAMPTZ,
    actual_device_id_pseudo VARCHAR(160),
    actual_device_type VARCHAR(80),
    actual_capability VARCHAR(80),
    actual_action VARCHAR(80),
    actual_value VARCHAR(255),
    actual_observed_at TIMESTAMPTZ,
    timing_absolute_error_minutes DOUBLE PRECISION,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    version BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT uk_ml_shadow_prediction_request UNIQUE (prediction_request_id),
    CONSTRAINT ck_ml_shadow_prediction_decision CHECK (prediction_decision IN ('PREDICT', 'ABSTAIN')),
    CONSTRAINT ck_ml_shadow_prediction_status CHECK (reconciliation_status IN
        ('UNRESOLVED', 'MATCHED', 'MISMATCHED', 'ABSTAINED', 'NO_OUTCOME_WITHIN_WINDOW',
         'UNSUPPORTED_ACTUAL', 'EXPIRED_UNRESOLVED', 'INFERENCE_ERROR')),
    CONSTRAINT ck_ml_shadow_prediction_scope CHECK (length(trim(prediction_request_id)) > 0)
);

CREATE INDEX idx_ml_shadow_prediction_property_status_cutoff
    ON ml_shadow_predictions(property_id, reconciliation_status, observation_cutoff_utc DESC);
CREATE INDEX idx_ml_shadow_prediction_assignment_generated
    ON ml_shadow_predictions(assignment_id, generated_at DESC);
CREATE INDEX idx_ml_shadow_prediction_model_window
    ON ml_shadow_predictions(property_id, model_version, generated_at DESC);
