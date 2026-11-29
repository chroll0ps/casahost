import { describe, expect, it } from 'vitest';
import { accessActivityWindow, buildDailyAccessActivity } from './DashboardAccessTrend';

describe('dashboard daily access trend', () => {
  it('seeds seven chronological local calendar days including zero-activity previous days', () => {
    const now = new Date(2026, 8, 9, 16, 30);
    const rows = buildDailyAccessActivity([
      { id: 1, accessPointId: 1, attemptedAt: new Date(2026, 8, 9, 8).toISOString(), decision: 'GRANTED' },
      { id: 2, accessPointId: 1, attemptedAt: new Date(2026, 8, 7, 8).toISOString(), decision: 'DENIED' },
    ], now);
    expect(rows).toHaveLength(7);
    expect(rows.map((row) => row.key)).toEqual(['2026-09-03', '2026-09-04', '2026-09-05', '2026-09-06', '2026-09-07', '2026-09-08', '2026-09-09']);
    expect(rows[0]).toMatchObject({ granted: 0, denied: 0 });
    expect(rows[4]).toMatchObject({ granted: 0, denied: 1 });
    expect(rows[6]).toMatchObject({ granted: 1, denied: 0 });
    expect(new Date(accessActivityWindow(now).from).getTime()).toBeLessThan(now.getTime());
  });
});
