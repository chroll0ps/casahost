import { describe, expect, it } from 'vitest';
import { summarizeAccessPasses } from './dashboardSummary';
import type { AccessPass } from '@/lib/guest-access/api';

const now = Date.parse('2026-09-08T12:00:00Z');
function pass(id: number, guestId: number, effectiveStatus: AccessPass['effectiveStatus'], validUntil: string): AccessPass {
  return { id, propertyId: 1, guest: { id: guestId, propertyId: 1, displayName: 'Test guest', status: 'ACTIVE' }, validFrom: '2026-09-01T00:00:00Z', validUntil, effectiveStatus, usesConsumed: 0 };
}
describe('returned pass summaries', () => {
  it('counts unique guests only from active passes and never treats scheduled validity as arrival', () => {
    expect(summarizeAccessPasses([
      pass(1, 1, 'ACTIVE', '2026-09-10T00:00:00Z'),
      pass(2, 1, 'ACTIVE', '2026-10-01T00:00:00Z'),
      pass(3, 2, 'SCHEDULED', '2026-09-10T00:00:00Z'),
      pass(4, 3, 'REVOKED', '2026-09-10T00:00:00Z'),
    ], now)).toEqual({ active: 2, activeGuests: 1, expiresSoon: 1, revoked: 1 });
  });
  it('does not fabricate records and ignores invalid/past expiry dates', () => {
    expect(summarizeAccessPasses([], now)).toEqual({ active: 0, activeGuests: 0, expiresSoon: 0, revoked: 0 });
    expect(summarizeAccessPasses([pass(1, 1, 'ACTIVE', 'invalid'), pass(2, 2, 'ACTIVE', '2026-09-07T00:00:00Z')], now).expiresSoon).toBe(0);
  });
});
