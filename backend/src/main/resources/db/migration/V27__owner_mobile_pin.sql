-- M8-R5A: dedicated Owner Mobile personal PIN credential.
-- Activation credentials remain one-time bootstrap secrets and Web Login PIN
-- remains a separate, disabled domain.  Never store the raw PIN.
ALTER TABLE users ADD COLUMN IF NOT EXISTS mobile_pin_hash VARCHAR(255);
ALTER TABLE users ADD COLUMN IF NOT EXISTS mobile_pin_set_at TIMESTAMP WITHOUT TIME ZONE;
