-- V4__property_memberships_foundation.sql
-- Property Memberships foundation for fine-grained resource scoping

CREATE TABLE IF NOT EXISTS property_memberships (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL,
    property_id VARCHAR(100) NOT NULL,
    role VARCHAR(50) NOT NULL DEFAULT 'OWNER',
    status VARCHAR(50) NOT NULL DEFAULT 'ACTIVE',
    valid_from TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    valid_until TIMESTAMP WITHOUT TIME ZONE,
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_user_property UNIQUE (user_id, property_id)
);
