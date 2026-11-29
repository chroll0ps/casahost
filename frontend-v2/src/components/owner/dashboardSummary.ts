import type { AccessPass } from '@/lib/guest-access/api';

/** Summaries of returned records only; capped lists are never presented as portfolio totals. */
export function summarizeAccessPasses(passes: AccessPass[], now: number) {
  const active = passes.filter((pass) => pass.effectiveStatus === 'ACTIVE');
  const expiresSoon = active.filter((pass) => {
    const expiry = Date.parse(pass.validUntil);
    return Number.isFinite(expiry) && expiry > now && expiry <= now + 7 * 24 * 60 * 60 * 1000;
  });
  return { active: active.length, activeGuests: new Set(active.map((pass) => pass.guest.id)).size, expiresSoon: expiresSoon.length, revoked: passes.filter((pass) => pass.effectiveStatus === 'REVOKED').length };
}
