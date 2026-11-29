import { canReuseOwnerChallenge, canReuseOwnerChallengeRequest } from '../challenge-lifecycle';
import { describe, expect, it } from 'vitest';

describe('owner challenge lifecycle', () => {
  const active = {
    mode: 'TEMPORARY_CODE' as const,
    challengeId: 'ch-a',
    expiresAt: '2026-09-14T12:02:00.000Z',
  };

  it('reuses one active challenge across rerenders and polling', () => {
    expect(canReuseOwnerChallenge(active, 'TEMPORARY_CODE', Date.parse('2026-09-14T12:00:00.000Z'))).toBe(true);
    expect(canReuseOwnerChallenge(active, 'TEMPORARY_CODE', Date.parse('2026-09-14T12:01:59.999Z'))).toBe(true);
  });

  it('does not reuse a challenge after server expiry', () => {
    expect(canReuseOwnerChallenge(active, 'TEMPORARY_CODE', Date.parse('2026-09-14T12:02:00.000Z'))).toBe(false);
  });

  it('keeps QR and Temporary Code lifecycles separate', () => {
    expect(canReuseOwnerChallenge(active, 'QR', Date.parse('2026-09-14T12:00:00.000Z'))).toBe(false);
  });

  it('does not reuse an incomplete challenge record', () => {
    expect(canReuseOwnerChallenge({ ...active, challengeId: '' }, 'TEMPORARY_CODE', Date.parse('2026-09-14T12:00:00.000Z'))).toBe(false);
  });

  it('reuses an in-flight initialization request before response data exists', () => {
    expect(canReuseOwnerChallengeRequest({ mode: 'TEMPORARY_CODE' }, 'TEMPORARY_CODE')).toBe(true);
    expect(canReuseOwnerChallengeRequest({ mode: 'QR' }, 'TEMPORARY_CODE')).toBe(false);
  });
});
