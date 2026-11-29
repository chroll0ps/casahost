-- CASAHOST Phase 25G-C1: Rule configuration and durable runtime foundations.
-- C1 only stores configuration. No RuleExecution rows are created by CRUD.

CREATE TABLE rules (
    id BIGSERIAL PRIMARY KEY,
    property_id BIGINT NOT NULL REFERENCES housings(id) ON DELETE RESTRICT,
    scene_id BIGINT NOT NULL REFERENCES scenes(id) ON DELETE RESTRICT,
    source_device_id BIGINT NOT NULL REFERENCES controllable_devices(id) ON DELETE RESTRICT,
    name VARCHAR(120) NOT NULL,
    description VARCHAR(1000),
    icon_key VARCHAR(50),
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    trigger_type VARCHAR(30) NOT NULL,
    source_field VARCHAR(50) NOT NULL,
    comparison_operator VARCHAR(10) NOT NULL,
    comparison_value VARCHAR(100) NOT NULL,
    reset_value VARCHAR(100),
    value_type VARCHAR(20) NOT NULL,
    cooldown_seconds INTEGER NOT NULL DEFAULT 0,
    created_by_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    version BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT ck_rule_trigger_type CHECK (trigger_type IN ('TELEMETRY_THRESHOLD', 'DEVICE_STATE_CHANGED')),
    CONSTRAINT ck_rule_comparison_operator CHECK (comparison_operator IN ('GT', 'GTE', 'LT', 'LTE', 'EQ', 'NEQ')),
    CONSTRAINT ck_rule_value_type CHECK (value_type IN ('NUMBER', 'BOOLEAN', 'ENUM')),
    CONSTRAINT ck_rule_cooldown_seconds CHECK (cooldown_seconds >= 0 AND cooldown_seconds <= 604800)
);

CREATE INDEX idx_rules_property_enabled_archived ON rules(property_id, enabled, deleted_at);
CREATE INDEX idx_rules_source_device_enabled_archived ON rules(source_device_id, enabled, deleted_at);
CREATE INDEX idx_rules_trigger_type_enabled_archived ON rules(trigger_type, enabled, deleted_at);
CREATE INDEX idx_rules_scene ON rules(scene_id);

-- Runtime state is intentionally separate from versioned Rule configuration.
-- C2 may update this row for every observation without incrementing rules.version.
CREATE TABLE rule_runtime_states (
    id BIGSERIAL PRIMARY KEY,
    rule_id BIGINT NOT NULL UNIQUE REFERENCES rules(id) ON DELETE CASCADE,
    condition_state VARCHAR(10) NOT NULL DEFAULT 'UNKNOWN',
    last_observed_value VARCHAR(100),
    last_evaluated_at TIMESTAMP WITH TIME ZONE,
    last_triggered_at TIMESTAMP WITH TIME ZONE,
    trigger_sequence BIGINT NOT NULL DEFAULT 0,
    configuration_version BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_rule_runtime_condition_state CHECK (condition_state IN ('UNKNOWN', 'TRUE', 'FALSE'))
);

CREATE INDEX idx_rule_runtime_condition_state ON rule_runtime_states(condition_state);

-- Reserved for C2/C3. C1 CRUD must never insert into this table.
CREATE TABLE rule_executions (
    id BIGSERIAL PRIMARY KEY,
    rule_id BIGINT NOT NULL REFERENCES rules(id) ON DELETE RESTRICT,
    property_id BIGINT NOT NULL REFERENCES housings(id) ON DELETE RESTRICT,
    scene_execution_id BIGINT REFERENCES scene_executions(id) ON DELETE RESTRICT,
    status VARCHAR(20) NOT NULL DEFAULT 'CLAIMED',
    triggered_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    trigger_event_type VARCHAR(40),
    safe_trigger_snapshot TEXT,
    idempotency_key VARCHAR(180),
    trigger_sequence BIGINT,
    causal_chain_id VARCHAR(128),
    automation_depth INTEGER,
    claimed_at TIMESTAMP WITH TIME ZONE,
    claim_owner VARCHAR(120),
    claim_expires_at TIMESTAMP WITH TIME ZONE,
    started_at TIMESTAMP WITH TIME ZONE,
    completed_at TIMESTAMP WITH TIME ZONE,
    failure_code VARCHAR(50),
    failure_message VARCHAR(500),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_rule_execution_status CHECK (status IN ('CLAIMED', 'TRIGGERED', 'SUCCESS', 'FAILED', 'SKIPPED')),
    CONSTRAINT ck_rule_execution_automation_depth CHECK (automation_depth IS NULL OR automation_depth >= 0)
);

-- PostgreSQL and H2 both allow multiple NULL values in a UNIQUE index, so
-- ordinary unique indexes preserve the intended "only when populated"
-- constraint while keeping the test/runtime migration portable.
CREATE UNIQUE INDEX uk_rule_execution_idempotency
    ON rule_executions(idempotency_key);
CREATE UNIQUE INDEX uk_rule_execution_trigger_sequence
    ON rule_executions(rule_id, trigger_sequence);
CREATE INDEX idx_rule_executions_rule_triggered ON rule_executions(rule_id, triggered_at);
CREATE INDEX idx_rule_executions_property_triggered ON rule_executions(property_id, triggered_at);
CREATE INDEX idx_rule_executions_status_triggered ON rule_executions(status, triggered_at);
