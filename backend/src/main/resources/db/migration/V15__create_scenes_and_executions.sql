-- CASAHOST Phase 25G-A1: scene definitions and execution-history foundation.
-- Scene deletion is an archive (active=false, deleted_at set), so execution
-- history remains queryable and is never cascaded away.

CREATE TABLE scenes (
    id BIGSERIAL PRIMARY KEY,
    property_id BIGINT NOT NULL REFERENCES housings(id) ON DELETE RESTRICT,
    name VARCHAR(120) NOT NULL,
    description VARCHAR(1000),
    icon_key VARCHAR(50),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    version BIGINT NOT NULL DEFAULT 0,
    deleted_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX idx_scenes_property_active ON scenes(property_id, active);
CREATE INDEX idx_scenes_updated_at ON scenes(updated_at);

CREATE TABLE scene_actions (
    id BIGSERIAL PRIMARY KEY,
    scene_id BIGINT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
    controllable_device_id BIGINT NOT NULL REFERENCES controllable_devices(id) ON DELETE RESTRICT,
    capability_code VARCHAR(50) NOT NULL,
    parameters_json TEXT NOT NULL DEFAULT '{}',
    execution_order INTEGER NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT uk_scene_action_order UNIQUE (scene_id, execution_order)
);

CREATE INDEX idx_scene_actions_scene_order ON scene_actions(scene_id, execution_order);
CREATE INDEX idx_scene_actions_device ON scene_actions(controllable_device_id);

CREATE TABLE scene_executions (
    id BIGSERIAL PRIMARY KEY,
    scene_id BIGINT NOT NULL REFERENCES scenes(id) ON DELETE RESTRICT,
    property_id BIGINT NOT NULL REFERENCES housings(id) ON DELETE RESTRICT,
    requested_by_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    idempotency_key VARCHAR(128),
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    requested_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at TIMESTAMP WITH TIME ZONE,
    completed_at TIMESTAMP WITH TIME ZONE,
    failure_code VARCHAR(50),
    failure_message VARCHAR(500),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX uk_scene_execution_idempotency
    ON scene_executions(scene_id, requested_by_user_id, idempotency_key);
CREATE INDEX idx_scene_executions_property ON scene_executions(property_id, requested_at);
CREATE INDEX idx_scene_executions_status ON scene_executions(status, requested_at);

CREATE TABLE scene_execution_actions (
    id BIGSERIAL PRIMARY KEY,
    scene_execution_id BIGINT NOT NULL REFERENCES scene_executions(id) ON DELETE CASCADE,
    scene_action_id BIGINT REFERENCES scene_actions(id) ON DELETE SET NULL,
    device_command_id BIGINT REFERENCES device_commands(id) ON DELETE RESTRICT,
    controllable_device_id BIGINT NOT NULL REFERENCES controllable_devices(id) ON DELETE RESTRICT,
    device_key VARCHAR(100) NOT NULL,
    device_display_name VARCHAR(255) NOT NULL,
    capability_code VARCHAR(50) NOT NULL,
    parameters_json TEXT NOT NULL DEFAULT '{}',
    execution_order INTEGER NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    failure_code VARCHAR(50),
    failure_message VARCHAR(500),
    started_at TIMESTAMP WITH TIME ZONE,
    completed_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX idx_scene_execution_actions_execution_order
    ON scene_execution_actions(scene_execution_id, execution_order);
CREATE INDEX idx_scene_execution_actions_command ON scene_execution_actions(device_command_id);
