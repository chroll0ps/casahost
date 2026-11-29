-- ======================================================================
-- V7: RENAME PORTAL ACCESS TOKEN TO INVITATION REFERENCE & ADD LIFECYCLE
-- ======================================================================

-- 1. Rename column portal_access_token to invitation_reference
ALTER TABLE owner_portal_entitlements RENAME COLUMN portal_access_token TO invitation_reference;

-- 2. Add invitation status and consumed timestamp columns
ALTER TABLE owner_portal_entitlements ADD COLUMN IF NOT EXISTS invitation_status VARCHAR(32) NOT NULL DEFAULT 'PENDING';
ALTER TABLE owner_portal_entitlements ADD COLUMN IF NOT EXISTS invitation_consumed_at TIMESTAMP;

-- 3. Rename index for clarity
ALTER INDEX IF EXISTS idx_entitlement_token RENAME TO idx_entitlement_invitation;
