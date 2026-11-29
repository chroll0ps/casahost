-- CASAHOST Phase 25G-C2B-1: server-generated execution provenance.
-- This migration only records lineage; it does not activate device-state Rules.

ALTER TABLE scene_executions
    ADD COLUMN origin_type VARCHAR(20),
    ADD COLUMN causal_chain_id VARCHAR(128),
    ADD COLUMN automation_depth INTEGER,
    ADD COLUMN origin_schedule_run_id BIGINT,
    ADD COLUMN origin_rule_execution_id BIGINT;

ALTER TABLE scene_executions
    ADD CONSTRAINT ck_scene_execution_origin_type
        CHECK (origin_type IS NULL OR origin_type IN ('MANUAL', 'SCHEDULE', 'RULE', 'SYSTEM'));

ALTER TABLE scene_executions
    ADD CONSTRAINT ck_scene_execution_automation_depth
        CHECK (automation_depth IS NULL OR automation_depth >= 0);

ALTER TABLE scene_executions
    ADD CONSTRAINT fk_scene_execution_origin_schedule_run
        FOREIGN KEY (origin_schedule_run_id) REFERENCES schedule_runs(id) ON DELETE SET NULL;

ALTER TABLE scene_executions
    ADD CONSTRAINT fk_scene_execution_origin_rule_execution
        FOREIGN KEY (origin_rule_execution_id) REFERENCES rule_executions(id) ON DELETE SET NULL;

CREATE INDEX idx_scene_executions_causal_chain
    ON scene_executions(causal_chain_id);
CREATE INDEX idx_scene_executions_origin_schedule
    ON scene_executions(origin_schedule_run_id);
CREATE INDEX idx_scene_executions_origin_rule
    ON scene_executions(origin_rule_execution_id);

ALTER TABLE rule_executions
    ADD COLUMN parent_rule_execution_id BIGINT;

ALTER TABLE rule_executions
    ADD CONSTRAINT fk_rule_execution_parent
        FOREIGN KEY (parent_rule_execution_id) REFERENCES rule_executions(id) ON DELETE SET NULL;

CREATE INDEX idx_rule_executions_parent
    ON rule_executions(parent_rule_execution_id);

ALTER TABLE device_commands
    ADD COLUMN scene_execution_id BIGINT;

ALTER TABLE device_commands
    ADD CONSTRAINT fk_device_command_scene_execution
        FOREIGN KEY (scene_execution_id) REFERENCES scene_executions(id) ON DELETE RESTRICT;

CREATE INDEX idx_device_commands_scene_execution
    ON device_commands(scene_execution_id);
