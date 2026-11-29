/** Server-clock based helpers for the Owner Web QR challenge surface. */
export function remainingQrSeconds(expiresAt: string | number | Date, now = Date.now()): number {
  const expiry = expiresAt instanceof Date
    ? expiresAt.getTime()
    : typeof expiresAt === 'number'
      ? expiresAt
      : Date.parse(expiresAt);
  if (!Number.isFinite(expiry)) return 0;
  return Math.max(0, Math.ceil((expiry - now) / 1000));
}

export function formatQrTime(seconds: number): string {
  const bounded = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${String(Math.floor(bounded / 60)).padStart(2, '0')}:${String(bounded % 60).padStart(2, '0')}`;
}

export type QrTimelineMarker = 'active' | 'complete' | 'pending';

export function qrTimelineMarker(status: string, index: number): QrTimelineMarker {
  if (status === 'SCANNED') return index === 1 ? 'active' : index === 0 ? 'complete' : 'pending';
  if (status === 'APPROVED') return index === 2 ? 'active' : index < 2 ? 'complete' : 'pending';
  if (status === 'CONSUMED') return index < 3 ? 'complete' : 'pending';
  if (status === 'EXPIRED' || status === 'REJECTED') return index === 3 ? 'active' : 'pending';
  return index === 0 ? 'active' : 'pending';
}
