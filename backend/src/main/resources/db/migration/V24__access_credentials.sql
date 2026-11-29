-- G3A: durable PIN and QR credential persistence primitives.
-- Presentation, authorization, lockout orchestration and physical access are deferred.

CREATE TABLE access_credentials (
    id BIGSERIAL PRIMARY KEY,
    property_id BIGINT NOT NULL REFERENCES housings(id) ON DELETE RESTRICT,
    access_pass_id BIGINT NOT NULL REFERENCES access_passes(id) ON DELETE RESTRICT,
    type VARCHAR(16) NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
    public_identifier VARCHAR(64) NOT NULL,
    pin_hash VARCHAR(255),
    qr_token_hash VARCHAR(64),
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TIMESTAMP WITH TIME ZONE,
    active_slot SMALLINT,
    created_by_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at TIMESTAMP WITH TIME ZONE,
    revoked_by_user_id BIGINT REFERENCES users(id) ON DELETE RESTRICT,
    revocation_reason VARCHAR(500),
    version BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT ck_access_credential_type CHECK (type IN ('PIN', 'QR')),
    CONSTRAINT ck_access_credential_status CHECK (status IN ('ACTIVE', 'REVOKED')),
    CONSTRAINT ck_access_credential_public_identifier_non_blank
        CHECK (length(btrim(public_identifier)) > 0),
    CONSTRAINT ck_access_credential_failed_attempts CHECK (failed_attempts >= 0),
    CONSTRAINT ck_access_credential_material CHECK ((
        (type = 'PIN' AND pin_hash IS NOT NULL AND qr_token_hash IS NULL)
        OR
        (type = 'QR' AND pin_hash IS NULL AND qr_token_hash IS NOT NULL)
    ) IS TRUE),
    CONSTRAINT ck_access_credential_revocation_state CHECK (
        (status = 'ACTIVE' AND revoked_at IS NULL)
        OR
        (status = 'REVOKED' AND revoked_at IS NOT NULL)
    ),
    CONSTRAINT ck_access_credential_active_slot CHECK ((
        (status = 'ACTIVE' AND active_slot = 1)
        OR
        (status = 'REVOKED' AND active_slot IS NULL)
    ) IS TRUE),
    CONSTRAINT ck_access_credential_qr_no_lockout CHECK (
        type <> 'QR'
        OR (failed_attempts = 0 AND locked_until IS NULL)
    ),
    CONSTRAINT uk_access_credential_property_public_identifier
        UNIQUE (property_id, public_identifier),
    CONSTRAINT uk_access_credential_property_qr_hash
        UNIQUE (property_id, qr_token_hash),
    CONSTRAINT uk_access_credential_active_slot
        UNIQUE (access_pass_id, type, active_slot)
);

CREATE INDEX idx_access_credentials_property_pass_type
    ON access_credentials(property_id, access_pass_id, type);
CREATE INDEX idx_access_credentials_property_status
    ON access_credentials(property_id, status);
