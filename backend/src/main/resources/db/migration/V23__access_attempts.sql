-- G2: server-authoritative access decisions and durable audit history.
-- Credentials and physical execution linkage are intentionally deferred.

CREATE TABLE access_attempts (
    id BIGSERIAL PRIMARY KEY,
    property_id BIGINT NOT NULL REFERENCES housings(id) ON DELETE RESTRICT,
    access_point_id BIGINT NOT NULL REFERENCES access_points(id) ON DELETE RESTRICT,
    guest_id BIGINT REFERENCES guests(id) ON DELETE RESTRICT,
    access_pass_id BIGINT REFERENCES access_passes(id) ON DELETE RESTRICT,
    access_request_id VARCHAR(128) NOT NULL,
    request_fingerprint VARCHAR(64) NOT NULL,
    attempted_at TIMESTAMP WITH TIME ZONE NOT NULL,
    decision VARCHAR(20) NOT NULL,
    denial_reason VARCHAR(50),
    physical_outcome VARCHAR(24) NOT NULL DEFAULT 'NOT_ATTEMPTED',
    correlation_id VARCHAR(100),
    completed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_access_attempt_property_request UNIQUE (property_id, access_request_id),
    CONSTRAINT ck_access_attempt_request_non_blank CHECK (length(btrim(access_request_id)) > 0),
    CONSTRAINT ck_access_attempt_decision CHECK (decision IN ('GRANTED', 'DENIED')),
    CONSTRAINT ck_access_attempt_denial_reason CHECK (
        (decision = 'GRANTED' AND denial_reason IS NULL)
        OR (decision = 'DENIED' AND denial_reason IS NOT NULL)
    ),
    CONSTRAINT ck_access_attempt_denial_code CHECK (
        denial_reason IS NULL OR denial_reason IN (
            'PASS_NOT_YET_ACTIVE',
            'PASS_EXPIRED',
            'PASS_REVOKED',
            'PASS_EXHAUSTED',
            'GUEST_ARCHIVED',
            'ACCESS_POINT_INACTIVE',
            'ACCESS_POINT_NOT_ALLOWED',
            'ACCESS_PASS_NOT_FOUND'
        )
    ),
    CONSTRAINT ck_access_attempt_physical_outcome CHECK (
        physical_outcome IN ('NOT_ATTEMPTED', 'PENDING', 'SUCCESS', 'FAILED', 'TIMEOUT', 'UNAVAILABLE')
    )
);

CREATE INDEX idx_access_attempts_property_time
    ON access_attempts(property_id, attempted_at DESC, id DESC);
CREATE INDEX idx_access_attempts_property_guest_time
    ON access_attempts(property_id, guest_id, attempted_at DESC, id DESC);
CREATE INDEX idx_access_attempts_property_point_time
    ON access_attempts(property_id, access_point_id, attempted_at DESC, id DESC);
CREATE INDEX idx_access_attempts_property_decision_time
    ON access_attempts(property_id, decision, attempted_at DESC, id DESC);
