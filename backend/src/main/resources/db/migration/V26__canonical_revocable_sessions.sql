-- M8-R2: bind all bearer credentials to the existing canonical WebSession.
ALTER TABLE web_sessions ADD COLUMN IF NOT EXISTS client_type VARCHAR(20) NOT NULL DEFAULT 'WEB';
ALTER TABLE web_sessions ADD COLUMN IF NOT EXISTS platform VARCHAR(20) DEFAULT 'UNKNOWN';
ALTER TABLE web_sessions ADD COLUMN IF NOT EXISTS trusted_device_id BIGINT REFERENCES trusted_devices(id) ON DELETE RESTRICT;
ALTER TABLE web_sessions ADD COLUMN IF NOT EXISTS refresh_token_hash VARCHAR(255);
ALTER TABLE web_sessions ADD COLUMN IF NOT EXISTS previous_refresh_token_hash VARCHAR(255);
ALTER TABLE web_sessions ADD COLUMN IF NOT EXISTS refresh_token_rotated_at TIMESTAMP WITHOUT TIME ZONE;
ALTER TABLE web_sessions ADD COLUMN IF NOT EXISTS last_seen_update_at TIMESTAMP WITHOUT TIME ZONE;

CREATE UNIQUE INDEX IF NOT EXISTS ux_web_sessions_refresh_token_hash
    ON web_sessions (refresh_token_hash) WHERE refresh_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_web_sessions_user_status
    ON web_sessions (user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_web_sessions_expiry
    ON web_sessions (expires_at, status);
CREATE INDEX IF NOT EXISTS idx_web_sessions_trusted_device
    ON web_sessions (trusted_device_id, status);
