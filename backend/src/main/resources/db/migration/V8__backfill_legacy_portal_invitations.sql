-- ======================================================================
-- V8: BACKFILL & INVALIDATE HISTORICAL PORTAL INVITATIONS FOR SAFETY
-- ======================================================================

-- Security Guarantee: Prevent historical pre-V7 invitation references from being reactivated.
-- Any pre-existing entitlement row with an invitation reference created prior to V8
-- that has no consumed timestamp is conservatively backfilled to CONSUMED.

UPDATE owner_portal_entitlements
SET invitation_status = 'CONSUMED',
    invitation_consumed_at = COALESCE(invitation_consumed_at, CURRENT_TIMESTAMP)
WHERE invitation_reference IS NOT NULL
  AND (invitation_status = 'PENDING' OR invitation_status IS NULL)
  AND created_at <= CURRENT_TIMESTAMP;
