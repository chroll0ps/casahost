-- M8-R1A: device-bound QR approval public keys. Private keys never enter the database.
ALTER TABLE trusted_devices ADD COLUMN IF NOT EXISTS approval_public_key TEXT;
ALTER TABLE trusted_devices ADD COLUMN IF NOT EXISTS approval_key_algorithm VARCHAR(32);
ALTER TABLE trusted_devices ADD COLUMN IF NOT EXISTS approval_key_id VARCHAR(64);
ALTER TABLE trusted_devices ADD COLUMN IF NOT EXISTS approval_key_registered_at TIMESTAMP WITHOUT TIME ZONE;
ALTER TABLE trusted_devices ADD COLUMN IF NOT EXISTS approval_key_revoked_at TIMESTAMP WITHOUT TIME ZONE;

CREATE UNIQUE INDEX IF NOT EXISTS ux_trusted_devices_approval_key_id
    ON trusted_devices (approval_key_id)
    WHERE approval_key_id IS NOT NULL;
