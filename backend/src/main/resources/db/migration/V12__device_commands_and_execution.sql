-- ======================================================================
-- CASAHOST DB MIGRATION - V12: Device Commands, Hardware Bindings & Operational States
-- Global Phase 25F - Execution Engine & Telemetry Foundations
-- ======================================================================

-- 1. Alter ControllerNodes Table to add Configuration Versioning
ALTER TABLE controller_nodes ADD COLUMN configuration_version BIGINT NOT NULL DEFAULT 1;

-- 2. Device Commands Execution Table
CREATE TABLE device_commands (
    id BIGSERIAL PRIMARY KEY,
    request_id VARCHAR(64) NOT NULL UNIQUE,
    controllable_device_id BIGINT NOT NULL REFERENCES controllable_devices(id) ON DELETE RESTRICT,
    controller_node_id BIGINT NOT NULL REFERENCES controller_nodes(id) ON DELETE RESTRICT,
    requested_by_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    capability_code VARCHAR(50) NOT NULL,
    parameters VARCHAR(2000) NOT NULL DEFAULT '{}',
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SENT', 'SUCCESS', 'FAILED', 'TIMEOUT', 'REJECTED')),
    failure_code VARCHAR(50),
    failure_message VARCHAR(255),
    requested_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    sent_at TIMESTAMP WITH TIME ZONE,
    acknowledged_at TIMESTAMP WITH TIME ZONE,
    completed_at TIMESTAMP WITH TIME ZONE,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    protocol_version VARCHAR(10) NOT NULL DEFAULT '1',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_dev_cmd_device ON device_commands(controllable_device_id);
CREATE INDEX idx_dev_cmd_req_user ON device_commands(requested_by_user_id);
CREATE INDEX idx_dev_cmd_timeout ON device_commands(expires_at, status);

-- 3. Hardware Controller Bindings Table (Single Source of Truth)
CREATE TABLE device_controller_bindings (
    id BIGSERIAL PRIMARY KEY,
    controllable_device_id BIGINT NOT NULL UNIQUE REFERENCES controllable_devices(id) ON DELETE RESTRICT,
    binding_type VARCHAR(30) NOT NULL CHECK (binding_type IN ('RELAY', 'IR', 'MOTOR', 'SERVO', 'GPIO_DIGITAL', 'GPIO_ANALOG', 'I2C')),
    binding_config VARCHAR(2000) NOT NULL DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 4. Confirmed Device Operational State & Latest Telemetry Table
CREATE TABLE device_operational_states (
    id BIGSERIAL PRIMARY KEY,
    controllable_device_id BIGINT NOT NULL UNIQUE REFERENCES controllable_devices(id) ON DELETE RESTRICT,
    state_payload VARCHAR(2000) NOT NULL DEFAULT '{}',
    latest_telemetry VARCHAR(2000) NOT NULL DEFAULT '{}',
    last_confirmed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 5. Controller Operational State & Availability Table
CREATE TABLE controller_operational_states (
    id BIGSERIAL PRIMARY KEY,
    controller_node_id BIGINT NOT NULL UNIQUE REFERENCES controller_nodes(id) ON DELETE RESTRICT,
    availability_status VARCHAR(20) NOT NULL DEFAULT 'OFFLINE' CHECK (availability_status IN ('ONLINE', 'OFFLINE')),
    applied_configuration_version BIGINT,
    ip_address VARCHAR(45),
    firmware_version VARCHAR(50),
    last_seen_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
