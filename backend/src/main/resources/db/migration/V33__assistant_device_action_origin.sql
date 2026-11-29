-- M10-R15.5: preserve the source of device commands for learning isolation.
ALTER TABLE device_commands
    ADD COLUMN origin_type VARCHAR(20) NOT NULL DEFAULT 'OWNER';

ALTER TABLE device_commands
    ADD CONSTRAINT ck_device_command_origin_type
    CHECK (origin_type IN ('OWNER', 'ASSISTANT', 'SYSTEM'));

CREATE INDEX idx_device_commands_origin_type
    ON device_commands(origin_type, requested_at DESC);
