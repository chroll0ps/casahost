import { describe, expect, it } from 'vitest';
import { formatQrTime, qrTimelineMarker, remainingQrSeconds } from '../qr-helpers';

describe('Owner Web QR expiry helpers', () => {
  it('never returns a negative countdown', () => {
    expect(remainingQrSeconds('2026-09-13T10:00:00.000Z', Date.parse('2026-09-13T10:00:02.000Z'))).toBe(0);
    expect(formatQrTime(-1)).toBe('00:00');
  });

  it('keeps one second visible as 00:01', () => {
    expect(formatQrTime(1)).toBe('00:01');
    expect(remainingQrSeconds('2026-09-13T10:00:01.000Z', Date.parse('2026-09-13T10:00:00.100Z'))).toBe(1);
  });

  it('does not mark skipped QR stages complete on expiry', () => {
    expect(qrTimelineMarker('EXPIRED', 0)).toBe('pending');
    expect(qrTimelineMarker('EXPIRED', 1)).toBe('pending');
    expect(qrTimelineMarker('EXPIRED', 2)).toBe('pending');
    expect(qrTimelineMarker('EXPIRED', 3)).toBe('active');
  });
});
