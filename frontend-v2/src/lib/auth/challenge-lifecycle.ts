export type OwnerChallengeMode = 'QR' | 'TEMPORARY_CODE';

export interface OwnerChallengeLifecycleData {
  mode: OwnerChallengeMode;
  challengeId: string;
  expiresAt: string;
}

/**
 * A server challenge is reusable while it is still within its server-issued
 * lifetime. The caller decides whether a terminal status or explicit refresh
 * should override this value; rerenders and polling never should.
 */
export function canReuseOwnerChallenge(
  lifecycle: OwnerChallengeLifecycleData | null | undefined,
  mode: OwnerChallengeMode,
  nowMs: number = Date.now(),
): boolean {
  if (!lifecycle || lifecycle.mode !== mode || !lifecycle.challengeId) return false;
  const expiryMs = Date.parse(lifecycle.expiresAt);
  return Number.isFinite(expiryMs) && expiryMs > nowMs;
}

/**
 * Reuses the current browser login transaction while its initialization
 * request is still in flight. Once a response exists, normal expiry rules
 * apply. This closes the Strict Mode/effect replay window that could create
 * a second challenge before the first response arrived.
 */
export function canReuseOwnerChallengeRequest(
  lifecycle: { mode: OwnerChallengeMode; data?: Pick<OwnerChallengeLifecycleData, 'challengeId' | 'expiresAt'> } | null | undefined,
  mode: OwnerChallengeMode,
  nowMs: number = Date.now(),
): boolean {
  if (!lifecycle || lifecycle.mode !== mode) return false;
  if (!lifecycle.data) return true;
  return canReuseOwnerChallenge({ ...lifecycle.data, mode }, mode, nowMs);
}
