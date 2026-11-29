-- M8-R5E: challenge-bound temporary web sign-in code.
-- Raw codes are returned once to the authenticated mobile owner and are
-- never persisted. The challenge's existing browser binding remains required
-- for verification and session consumption.
ALTER TABLE web_login_challenges ADD COLUMN IF NOT EXISTS temporary_code_requested BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE web_login_challenges ADD COLUMN IF NOT EXISTS temporary_code_hash VARCHAR(255);
ALTER TABLE web_login_challenges ADD COLUMN IF NOT EXISTS temporary_code_issued_at TIMESTAMP WITHOUT TIME ZONE;
ALTER TABLE web_login_challenges ADD COLUMN IF NOT EXISTS temporary_code_expires_at TIMESTAMP WITHOUT TIME ZONE;
ALTER TABLE web_login_challenges ADD COLUMN IF NOT EXISTS temporary_code_consumed_at TIMESTAMP WITHOUT TIME ZONE;
ALTER TABLE web_login_challenges ADD COLUMN IF NOT EXISTS temporary_code_attempts INT NOT NULL DEFAULT 0;
ALTER TABLE web_login_challenges ADD COLUMN IF NOT EXISTS temporary_code_max_attempts INT NOT NULL DEFAULT 5;
CREATE INDEX IF NOT EXISTS idx_web_login_challenges_temp_code_expiry
    ON web_login_challenges (temporary_code_requested, temporary_code_expires_at);
