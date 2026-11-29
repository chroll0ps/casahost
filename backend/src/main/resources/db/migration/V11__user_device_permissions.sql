-- V11__user_device_permissions.sql
-- Flyway migration for Phase 25E: UserDevicePermission and UserDeviceCommandPermission domain

CREATE TABLE user_device_permissions (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    controllable_device_id BIGINT NOT NULL REFERENCES controllable_devices(id) ON DELETE RESTRICT,
    view_effect VARCHAR(20) NOT NULL DEFAULT 'INHERIT',
    control_effect VARCHAR(20) NOT NULL DEFAULT 'INHERIT',
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    valid_from TIMESTAMP WITH TIME ZONE,
    valid_until TIMESTAMP WITH TIME ZONE,
    created_by_admin_id BIGINT REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_user_controllable_device UNIQUE (user_id, controllable_device_id),
    CONSTRAINT chk_user_dev_perm_view_effect CHECK (view_effect IN ('ALLOW', 'DENY', 'INHERIT')),
    CONSTRAINT chk_user_dev_perm_ctrl_effect CHECK (control_effect IN ('ALLOW', 'DENY', 'INHERIT')),
    CONSTRAINT chk_user_dev_perm_status CHECK (status IN ('ACTIVE', 'REVOKED')),
    CONSTRAINT chk_user_dev_perm_validity CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until > valid_from)
);

CREATE TABLE user_device_command_permissions (
    id BIGSERIAL PRIMARY KEY,
    user_device_permission_id BIGINT NOT NULL REFERENCES user_device_permissions(id) ON DELETE RESTRICT,
    capability_code VARCHAR(50) NOT NULL,
    effect VARCHAR(20) NOT NULL DEFAULT 'INHERIT',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_user_dev_cmd_perm UNIQUE (user_device_permission_id, capability_code),
    CONSTRAINT chk_user_dev_cmd_perm_effect CHECK (effect IN ('ALLOW', 'DENY', 'INHERIT'))
);

CREATE INDEX idx_user_dev_perm_dev ON user_device_permissions(controllable_device_id);
