-- CASAHOST Phase 25G-B1: durable scheduling intent and future run history.
-- B1 CRUD never creates schedule_runs; the table is reserved for the B2 engine.

CREATE TABLE schedules (
    id BIGSERIAL PRIMARY KEY,
    property_id BIGINT NOT NULL REFERENCES housings(id) ON DELETE RESTRICT,
    scene_id BIGINT NOT NULL REFERENCES scenes(id) ON DELETE RESTRICT,
    name VARCHAR(120) NOT NULL,
    description VARCHAR(1000),
    icon_key VARCHAR(50),
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    timezone VARCHAR(64) NOT NULL,
    recurrence_type VARCHAR(20) NOT NULL,
    local_time TIME NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE,
    next_run_at TIMESTAMP WITH TIME ZONE,
    last_run_at TIMESTAMP WITH TIME ZONE,
    created_by_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    version BIGINT NOT NULL DEFAULT 0,
    deleted_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT ck_schedule_recurrence_type CHECK (recurrence_type IN ('ONCE', 'DAILY', 'WEEKDAYS', 'WEEKENDS', 'CUSTOM_DAYS')),
    CONSTRAINT ck_schedule_dates CHECK (end_date IS NULL OR end_date >= start_date),
    CONSTRAINT ck_schedule_disabled_next_run CHECK (enabled OR next_run_at IS NULL)
);

CREATE INDEX idx_schedules_property_active ON schedules(property_id, enabled, deleted_at);
CREATE INDEX idx_schedules_next_run ON schedules(enabled, next_run_at);
CREATE INDEX idx_schedules_scene ON schedules(scene_id);

CREATE TABLE schedule_days (
    id BIGSERIAL PRIMARY KEY,
    schedule_id BIGINT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    day_of_week VARCHAR(9) NOT NULL,
    CONSTRAINT uk_schedule_day UNIQUE (schedule_id, day_of_week),
    CONSTRAINT ck_schedule_day_of_week CHECK (day_of_week IN ('MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'))
);

CREATE INDEX idx_schedule_days_schedule ON schedule_days(schedule_id);

-- Reserved durable history for B2. No B1 request writes this table.
CREATE TABLE schedule_runs (
    id BIGSERIAL PRIMARY KEY,
    schedule_id BIGINT NOT NULL REFERENCES schedules(id) ON DELETE RESTRICT,
    property_id BIGINT NOT NULL REFERENCES housings(id) ON DELETE RESTRICT,
    planned_at TIMESTAMP WITH TIME ZONE NOT NULL,
    claimed_at TIMESTAMP WITH TIME ZONE,
    claim_owner VARCHAR(120),
    claim_expires_at TIMESTAMP WITH TIME ZONE,
    started_at TIMESTAMP WITH TIME ZONE,
    completed_at TIMESTAMP WITH TIME ZONE,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    scene_execution_id BIGINT REFERENCES scene_executions(id) ON DELETE RESTRICT,
    idempotency_key VARCHAR(180),
    failure_code VARCHAR(50),
    failure_message VARCHAR(500),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_schedule_run_occurrence UNIQUE (schedule_id, planned_at),
    CONSTRAINT uk_schedule_run_idempotency UNIQUE (idempotency_key),
    CONSTRAINT ck_schedule_run_status CHECK (status IN ('PENDING', 'CLAIMED', 'TRIGGERED', 'SUCCESS', 'FAILED', 'SKIPPED'))
);

CREATE INDEX idx_schedule_runs_property_planned ON schedule_runs(property_id, planned_at);
CREATE INDEX idx_schedule_runs_schedule_planned ON schedule_runs(schedule_id, planned_at);
CREATE INDEX idx_schedule_runs_status_planned ON schedule_runs(status, planned_at);
