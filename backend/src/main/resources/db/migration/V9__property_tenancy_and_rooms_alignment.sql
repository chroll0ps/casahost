-- ======================================================================
-- V9: PROPERTY TENANCY, STRICT NULLABILITY & INDEX ALIGNMENT
-- ======================================================================

-- 1. Add tenant_id as nullable initially
ALTER TABLE housings ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(100);

-- 2. Add FK constraint with ON DELETE RESTRICT (Deleting a tenant cannot orphan properties)
ALTER TABLE housings 
    ADD CONSTRAINT fk_housings_tenant 
    FOREIGN KEY (tenant_id) 
    REFERENCES tenants(id) 
    ON DELETE RESTRICT;

-- 3. Backfill legacy housings to default global tenant before enforcing NOT NULL constraint
UPDATE housings 
SET tenant_id = 'tenant-casahost-global-01' 
WHERE tenant_id IS NULL;

-- 4. Enforce NOT NULL constraint
ALTER TABLE housings ALTER COLUMN tenant_id SET NOT NULL;

-- 5. Create performant indexes safely (Audit verified no duplicate equivalent indexes exist)
CREATE INDEX IF NOT EXISTS idx_housings_tenant ON housings(tenant_id);
CREATE INDEX IF NOT EXISTS idx_rooms_housing ON rooms(housing_id);
CREATE INDEX IF NOT EXISTS idx_prop_mem_user_status ON property_memberships(user_id, status);
