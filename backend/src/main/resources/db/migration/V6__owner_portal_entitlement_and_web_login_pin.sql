-- ======================================================================
-- V6: OWNER PORTAL ENTITLEMENT & OWNER WEB LOGIN PIN DOMAIN
-- ======================================================================

-- 1. Owner Portal Entitlements
CREATE TABLE IF NOT EXISTS owner_portal_entitlements (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tenant_id VARCHAR(100) REFERENCES tenants(id) ON DELETE SET NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'PENDING_APPROVAL', -- NOT_PROVISIONED, PENDING_APPROVAL, ACTIVE, SUSPENDED, REVOKED, EXPIRED
    portal_access_token VARCHAR(128) UNIQUE,
    expires_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_entitlement_user ON owner_portal_entitlements(user_id);
CREATE INDEX IF NOT EXISTS idx_entitlement_token ON owner_portal_entitlements(portal_access_token);
CREATE INDEX IF NOT EXISTS idx_entitlement_status ON owner_portal_entitlements(status);

-- 2. Owner Web Login PINs (Distinct from Activation PIN and Guest Access PIN)
CREATE TABLE IF NOT EXISTS owner_web_login_pins (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    trusted_device_id BIGINT REFERENCES trusted_devices(id) ON DELETE SET NULL,
    hashed_pin VARCHAR(255) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE', -- ACTIVE, CONSUMED, EXPIRED, REVOKED
    attempts INT NOT NULL DEFAULT 0,
    max_attempts INT NOT NULL DEFAULT 3,
    expires_at TIMESTAMP NOT NULL,
    consumed_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_web_login_pin_user ON owner_web_login_pins(user_id);
CREATE INDEX IF NOT EXISTS idx_web_login_pin_device ON owner_web_login_pins(trusted_device_id);
CREATE INDEX IF NOT EXISTS idx_web_login_pin_status ON owner_web_login_pins(status);
