-- CASAHOST G1: property-scoped guest and access management foundation.
-- Credentials, attempts, terminals and physical execution are deliberately
-- deferred to later phases.

CREATE TABLE guests (
    id BIGSERIAL PRIMARY KEY,
    property_id BIGINT NOT NULL REFERENCES housings(id) ON DELETE RESTRICT,
    display_name VARCHAR(120) NOT NULL,
    email VARCHAR(254),
    phone VARCHAR(50),
    notes VARCHAR(1000),
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
    created_by_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    archived_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT ck_guests_display_name_not_blank CHECK (length(btrim(display_name)) > 0)
);

CREATE TABLE access_points (
    id BIGSERIAL PRIMARY KEY,
    property_id BIGINT NOT NULL REFERENCES housings(id) ON DELETE RESTRICT,
    room_id BIGINT REFERENCES rooms(id) ON DELETE RESTRICT,
    device_id BIGINT NOT NULL REFERENCES controllable_devices(id) ON DELETE RESTRICT,
    display_name VARCHAR(120) NOT NULL,
    type VARCHAR(20) NOT NULL DEFAULT 'DOOR' CHECK (type IN ('DOOR')),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_access_point_device UNIQUE (device_id),
    CONSTRAINT ck_access_points_display_name_not_blank CHECK (length(btrim(display_name)) > 0)
);

CREATE TABLE access_passes (
    id BIGSERIAL PRIMARY KEY,
    property_id BIGINT NOT NULL REFERENCES housings(id) ON DELETE RESTRICT,
    guest_id BIGINT NOT NULL REFERENCES guests(id) ON DELETE RESTRICT,
    valid_from TIMESTAMP WITH TIME ZONE NOT NULL,
    valid_until TIMESTAMP WITH TIME ZONE NOT NULL,
    max_uses BIGINT,
    uses_consumed BIGINT NOT NULL DEFAULT 0,
    revoked_at TIMESTAMP WITH TIME ZONE,
    revoked_by_user_id BIGINT REFERENCES users(id) ON DELETE RESTRICT,
    revocation_reason VARCHAR(500),
    created_by_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    version BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_access_pass_validity CHECK (valid_until > valid_from),
    CONSTRAINT ck_access_pass_max_uses CHECK (max_uses IS NULL OR max_uses >= 1),
    CONSTRAINT ck_access_pass_uses_consumed CHECK (uses_consumed >= 0),
    CONSTRAINT ck_access_pass_revocation CHECK (
        (revoked_at IS NULL AND revoked_by_user_id IS NULL)
        OR revoked_at IS NOT NULL
    )
);

CREATE TABLE access_pass_access_points (
    access_pass_id BIGINT NOT NULL REFERENCES access_passes(id) ON DELETE RESTRICT,
    access_point_id BIGINT NOT NULL REFERENCES access_points(id) ON DELETE RESTRICT,
    PRIMARY KEY (access_pass_id, access_point_id)
);

CREATE INDEX idx_guests_property_status_created
    ON guests(property_id, status, created_at);
CREATE INDEX idx_access_points_property_active
    ON access_points(property_id, active);
CREATE INDEX idx_access_passes_property_validity
    ON access_passes(property_id, valid_from, valid_until);
CREATE INDEX idx_access_passes_guest
    ON access_passes(guest_id);
CREATE INDEX idx_access_pass_scope_point
    ON access_pass_access_points(access_point_id);
