-- Physical CASAHOST hardware inventory. V1-V13 remain immutable.
CREATE TABLE hardware_assets (
    id BIGSERIAL PRIMARY KEY,
    asset_name VARCHAR(255) NOT NULL,
    hardware_type VARCHAR(50) NOT NULL,
    model VARCHAR(150),
    manufacturer VARCHAR(150),
    hardware_uid VARCHAR(150) NOT NULL,
    mac_address VARCHAR(17),
    firmware_version VARCHAR(100),
    hardware_revision VARCHAR(100),
    status VARCHAR(30) NOT NULL DEFAULT 'IN_STOCK',
    notes VARCHAR(2000),
    purchase_date DATE,
    vendor VARCHAR(150),
    purchase_reference VARCHAR(150),
    cost NUMERIC(14,2),
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_hardware_assets_uid UNIQUE (hardware_uid),
    CONSTRAINT uk_hardware_assets_mac UNIQUE (mac_address),
    CONSTRAINT ck_hardware_assets_status CHECK (status IN ('IN_STOCK', 'INSTALLED', 'MAINTENANCE', 'RETIRED'))
);

CREATE INDEX idx_hardware_assets_status ON hardware_assets(status);
CREATE INDEX idx_hardware_assets_type ON hardware_assets(hardware_type);
CREATE INDEX idx_hardware_assets_search ON hardware_assets(asset_name, hardware_uid);

ALTER TABLE controller_nodes ADD COLUMN hardware_asset_id BIGINT REFERENCES hardware_assets(id) ON DELETE RESTRICT;
ALTER TABLE controller_nodes ADD COLUMN hardware_assigned_at TIMESTAMP WITHOUT TIME ZONE;
-- A regular unique index is portable across PostgreSQL and the H2 test profile;
-- both permit multiple NULLs, so simulation nodes remain unassigned.
CREATE UNIQUE INDEX uk_controller_nodes_hardware_asset ON controller_nodes(hardware_asset_id);
CREATE INDEX idx_controller_nodes_hardware_asset ON controller_nodes(hardware_asset_id);
