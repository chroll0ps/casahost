-- V10__controllable_devices_and_controller_nodes.sql
-- Flyway migration for Phase 25D: Logical Controllable Devices, Controller Nodes, and Capabilities

CREATE TABLE controller_nodes (
    id BIGSERIAL PRIMARY KEY,
    controller_key VARCHAR(100) NOT NULL UNIQUE,
    name VARCHAR(255) NOT NULL,
    controller_type VARCHAR(50) NOT NULL,
    property_id BIGINT NOT NULL REFERENCES housings(id) ON DELETE RESTRICT,
    room_id BIGINT REFERENCES rooms(id) ON DELETE RESTRICT,
    box_id VARCHAR(100) UNIQUE,
    hardware_uid VARCHAR(100),
    mac_address VARCHAR(100),
    firmware_version VARCHAR(50),
    status VARCHAR(50) NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE controllable_devices (
    id BIGSERIAL PRIMARY KEY,
    device_key VARCHAR(100) NOT NULL UNIQUE,
    display_name VARCHAR(255) NOT NULL,
    device_type VARCHAR(50) NOT NULL,
    configuration_status VARCHAR(50) NOT NULL DEFAULT 'ACTIVE',
    property_id BIGINT NOT NULL REFERENCES housings(id) ON DELETE RESTRICT,
    room_id BIGINT REFERENCES rooms(id) ON DELETE RESTRICT,
    controller_node_id BIGINT REFERENCES controller_nodes(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE device_capabilities (
    id BIGSERIAL PRIMARY KEY,
    controllable_device_id BIGINT NOT NULL REFERENCES controllable_devices(id) ON DELETE CASCADE,
    capability_code VARCHAR(50) NOT NULL,
    value_type VARCHAR(20) NOT NULL DEFAULT 'ACTION',
    min_value NUMERIC(10,2),
    max_value NUMERIC(10,2),
    unit VARCHAR(20),
    allowed_values_json TEXT,
    CONSTRAINT uk_device_capability UNIQUE (controllable_device_id, capability_code)
);

CREATE INDEX idx_ctrl_nodes_prop ON controller_nodes(property_id);
CREATE INDEX idx_ctrl_nodes_room ON controller_nodes(room_id);
CREATE INDEX idx_ctrl_dev_prop ON controllable_devices(property_id);
CREATE INDEX idx_ctrl_dev_room ON controllable_devices(room_id);
CREATE INDEX idx_ctrl_dev_node ON controllable_devices(controller_node_id);

-- Migrate legacy 3 Controller Nodes if legacy housings exist
INSERT INTO controller_nodes (controller_key, name, controller_type, property_id, room_id, box_id, status)
SELECT 'ctrl_legacy_box_rpi_room_01', 'Living Room RPi Controller', 'RASPBERRY_PI', r.housing_id, r.id, 'BOX_RPI_ROOM_01', 'ACTIVE'
FROM rooms r WHERE r.box_id = 'BOX_RPI_ROOM_01'
AND NOT EXISTS (SELECT 1 FROM controller_nodes WHERE controller_key = 'ctrl_legacy_box_rpi_room_01');

INSERT INTO controller_nodes (controller_key, name, controller_type, property_id, room_id, box_id, status)
SELECT 'ctrl_legacy_box_esp32_central', 'Villa Central ESP32 Controller', 'ESP32', h.id, NULL, 'BOX_ESP32_CENTRAL', 'ACTIVE'
FROM housings h WHERE (h.name LIKE '%Villa%' OR h.id = 1)
AND NOT EXISTS (SELECT 1 FROM controller_nodes WHERE controller_key = 'ctrl_legacy_box_esp32_central')
LIMIT 1;

INSERT INTO controller_nodes (controller_key, name, controller_type, property_id, room_id, box_id, status)
SELECT 'ctrl_legacy_box_rpi_room_02', 'Apartment Bedroom Controller', 'RASPBERRY_PI', r.housing_id, r.id, 'BOX_RPI_ROOM_02', 'ACTIVE'
FROM rooms r WHERE r.box_id = 'BOX_RPI_ROOM_02'
AND NOT EXISTS (SELECT 1 FROM controller_nodes WHERE controller_key = 'ctrl_legacy_box_rpi_room_02');

-- Migrate legacy 7 Controllable Devices from legacy devices table if present
INSERT INTO controllable_devices (device_key, display_name, device_type, configuration_status, property_id, room_id, controller_node_id)
SELECT 
    'dev_legacy_' || d.id,
    d.name,
    CASE 
        WHEN d.type = 'DOOR' THEN 'DOOR_LOCK'
        WHEN d.type = 'SENSOR' THEN 'SMOKE_SENSOR'
        ELSE d.type
    END,
    'ACTIVE',
    d.housing_id,
    d.room_id,
    cn.id
FROM devices d
LEFT JOIN controller_nodes cn ON d.box_id = cn.box_id
WHERE NOT EXISTS (SELECT 1 FROM controllable_devices cd WHERE cd.device_key = 'dev_legacy_' || d.id);

-- Seed capabilities for migrated legacy devices
INSERT INTO device_capabilities (controllable_device_id, capability_code, value_type)
SELECT cd.id, 'TURN_ON', 'ACTION' FROM controllable_devices cd 
WHERE cd.device_type IN ('LIGHT', 'AIR_CONDITIONER')
AND NOT EXISTS (SELECT 1 FROM device_capabilities dc WHERE dc.controllable_device_id = cd.id AND dc.capability_code = 'TURN_ON');

INSERT INTO device_capabilities (controllable_device_id, capability_code, value_type)
SELECT cd.id, 'TURN_OFF', 'ACTION' FROM controllable_devices cd 
WHERE cd.device_type IN ('LIGHT', 'AIR_CONDITIONER')
AND NOT EXISTS (SELECT 1 FROM device_capabilities dc WHERE dc.controllable_device_id = cd.id AND dc.capability_code = 'TURN_OFF');

INSERT INTO device_capabilities (controllable_device_id, capability_code, value_type)
SELECT cd.id, 'LOCK', 'ACTION' FROM controllable_devices cd 
WHERE cd.device_type = 'DOOR_LOCK'
AND NOT EXISTS (SELECT 1 FROM device_capabilities dc WHERE dc.controllable_device_id = cd.id AND dc.capability_code = 'LOCK');

INSERT INTO device_capabilities (controllable_device_id, capability_code, value_type)
SELECT cd.id, 'UNLOCK', 'ACTION' FROM controllable_devices cd 
WHERE cd.device_type = 'DOOR_LOCK'
AND NOT EXISTS (SELECT 1 FROM device_capabilities dc WHERE dc.controllable_device_id = cd.id AND dc.capability_code = 'UNLOCK');

INSERT INTO device_capabilities (controllable_device_id, capability_code, value_type, min_value, max_value, unit)
SELECT cd.id, 'SET_TEMPERATURE', 'NUMERIC', 16.0, 30.0, 'CELSIUS' FROM controllable_devices cd 
WHERE cd.device_type = 'AIR_CONDITIONER'
AND NOT EXISTS (SELECT 1 FROM device_capabilities dc WHERE dc.controllable_device_id = cd.id AND dc.capability_code = 'SET_TEMPERATURE');

INSERT INTO device_capabilities (controllable_device_id, capability_code, value_type, allowed_values_json)
SELECT cd.id, 'SET_MODE', 'ENUM', '["COOL", "HEAT", "AUTO", "FAN"]' FROM controllable_devices cd 
WHERE cd.device_type = 'AIR_CONDITIONER'
AND NOT EXISTS (SELECT 1 FROM device_capabilities dc WHERE dc.controllable_device_id = cd.id AND dc.capability_code = 'SET_MODE');

INSERT INTO device_capabilities (controllable_device_id, capability_code, value_type, unit)
SELECT cd.id, 'READ_POWER', 'NUMERIC', 'WATT' FROM controllable_devices cd 
WHERE cd.device_type = 'ENERGY_METER'
AND NOT EXISTS (SELECT 1 FROM device_capabilities dc WHERE dc.controllable_device_id = cd.id AND dc.capability_code = 'READ_POWER');

INSERT INTO device_capabilities (controllable_device_id, capability_code, value_type)
SELECT cd.id, 'READ_SMOKE', 'ACTION' FROM controllable_devices cd 
WHERE cd.device_type = 'SMOKE_SENSOR'
AND NOT EXISTS (SELECT 1 FROM device_capabilities dc WHERE dc.controllable_device_id = cd.id AND dc.capability_code = 'READ_SMOKE');
