-- M10-R1: additive provenance and historical telemetry foundation.
-- Existing rows intentionally receive UNKNOWN; this migration never guesses
-- environment, physical source, timezone, or historical state.

ALTER TABLE housings ADD COLUMN timezone VARCHAR(64);

ALTER TABLE controller_nodes
    ADD COLUMN physical_source VARCHAR(24) NOT NULL DEFAULT 'UNKNOWN';
ALTER TABLE controller_nodes
    ADD CONSTRAINT ck_controller_nodes_physical_source
        CHECK (physical_source IN ('REAL_CONTROLLER', 'SIMULATOR', 'UNKNOWN'));

ALTER TABLE device_commands
    ADD COLUMN data_environment VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN',
    ADD COLUMN physical_source VARCHAR(24) NOT NULL DEFAULT 'UNKNOWN';
ALTER TABLE device_commands
    ADD CONSTRAINT ck_device_commands_data_environment
        CHECK (data_environment IN ('PRODUCTION', 'DEVELOPMENT', 'TEST', 'UNKNOWN'));
ALTER TABLE device_commands
    ADD CONSTRAINT ck_device_commands_physical_source
        CHECK (physical_source IN ('REAL_CONTROLLER', 'SIMULATOR', 'UNKNOWN'));

ALTER TABLE scene_executions
    ADD COLUMN data_environment VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN';
ALTER TABLE scene_executions
    ADD CONSTRAINT ck_scene_executions_data_environment
        CHECK (data_environment IN ('PRODUCTION', 'DEVELOPMENT', 'TEST', 'UNKNOWN'));

ALTER TABLE schedule_runs
    ADD COLUMN data_environment VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN';
ALTER TABLE schedule_runs
    ADD CONSTRAINT ck_schedule_runs_data_environment
        CHECK (data_environment IN ('PRODUCTION', 'DEVELOPMENT', 'TEST', 'UNKNOWN'));

ALTER TABLE rule_executions
    ADD COLUMN data_environment VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN';
ALTER TABLE rule_executions
    ADD CONSTRAINT ck_rule_executions_data_environment
        CHECK (data_environment IN ('PRODUCTION', 'DEVELOPMENT', 'TEST', 'UNKNOWN'));

CREATE TABLE device_state_history (
    id BIGSERIAL PRIMARY KEY,
    property_id BIGINT NOT NULL,
    room_id BIGINT,
    controllable_device_id BIGINT NOT NULL,
    device_key VARCHAR(100) NOT NULL,
    state_json VARCHAR(2000) NOT NULL,
    observed_at TIMESTAMP WITH TIME ZONE NOT NULL,
    received_at TIMESTAMP WITH TIME ZONE NOT NULL,
    state_revision BIGINT NOT NULL,
    request_id VARCHAR(64),
    device_command_id BIGINT,
    scene_execution_id BIGINT,
    origin_type VARCHAR(20),
    causal_chain_id VARCHAR(128),
    automation_depth INTEGER,
    origin_schedule_run_id BIGINT,
    origin_rule_execution_id BIGINT,
    data_environment VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN',
    physical_source VARCHAR(24) NOT NULL DEFAULT 'UNKNOWN',
    state_fingerprint VARCHAR(64) NOT NULL,
    CONSTRAINT ck_state_history_origin_type
        CHECK (origin_type IS NULL OR origin_type IN ('MANUAL', 'SCHEDULE', 'RULE', 'SYSTEM')),
    CONSTRAINT ck_state_history_environment
        CHECK (data_environment IN ('PRODUCTION', 'DEVELOPMENT', 'TEST', 'UNKNOWN')),
    CONSTRAINT ck_state_history_source
        CHECK (physical_source IN ('REAL_CONTROLLER', 'SIMULATOR', 'UNKNOWN')),
    CONSTRAINT ck_state_history_depth
        CHECK (automation_depth IS NULL OR automation_depth >= 0),
    CONSTRAINT uk_state_history_device_revision UNIQUE (controllable_device_id, state_revision)
);
CREATE INDEX idx_state_history_property_observed
    ON device_state_history(property_id, observed_at);
CREATE INDEX idx_state_history_device_observed
    ON device_state_history(controllable_device_id, observed_at);

CREATE TABLE sensor_telemetry_history (
    id BIGSERIAL PRIMARY KEY,
    property_id BIGINT NOT NULL,
    room_id BIGINT,
    controllable_device_id BIGINT NOT NULL,
    device_key VARCHAR(100) NOT NULL,
    capability_code VARCHAR(50) NOT NULL,
    value_type VARCHAR(12) NOT NULL,
    numeric_value NUMERIC(20,6),
    boolean_value BOOLEAN,
    unit VARCHAR(20),
    observed_at TIMESTAMP WITH TIME ZONE NOT NULL,
    received_at TIMESTAMP WITH TIME ZONE NOT NULL,
    data_environment VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN',
    physical_source VARCHAR(24) NOT NULL DEFAULT 'UNKNOWN',
    value_fingerprint VARCHAR(64) NOT NULL,
    CONSTRAINT ck_sensor_history_capability CHECK (
        capability_code IN ('READ_TEMPERATURE', 'READ_HUMIDITY', 'READ_PRESENCE',
                            'READ_GAS', 'READ_SMOKE', 'READ_POWER')),
    CONSTRAINT ck_sensor_history_value_type CHECK (value_type IN ('NUMERIC', 'BOOLEAN')),
    CONSTRAINT ck_sensor_history_value_shape CHECK (
        (value_type = 'NUMERIC' AND numeric_value IS NOT NULL AND boolean_value IS NULL)
        OR (value_type = 'BOOLEAN' AND numeric_value IS NULL AND boolean_value IS NOT NULL)),
    CONSTRAINT ck_sensor_history_environment
        CHECK (data_environment IN ('PRODUCTION', 'DEVELOPMENT', 'TEST', 'UNKNOWN')),
    CONSTRAINT ck_sensor_history_source
        CHECK (physical_source IN ('REAL_CONTROLLER', 'SIMULATOR', 'UNKNOWN'))
);
CREATE INDEX idx_sensor_history_property_observed
    ON sensor_telemetry_history(property_id, observed_at);
CREATE INDEX idx_sensor_history_device_observed
    ON sensor_telemetry_history(controllable_device_id, observed_at);
CREATE INDEX idx_sensor_history_property_capability
    ON sensor_telemetry_history(property_id, capability_code, observed_at);
