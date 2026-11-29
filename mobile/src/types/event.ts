/**
 * CASAHOST Owner Mobile — property activity event contract.
 *
 * These records mirror the existing Spring Boot Event entity returned by
 * /api/events/housing/{housingId}/recent.
 */
export interface OwnerActivityEvent {
  id: number | string;
  type: string;
  source: string;
  description: string;
  severity: string;
  housingId: number;
  deviceId?: number | null;
  createdAt?: string | null;
  /** Optional server correlation; local command activity is session-only, not audit storage. */
  requestId?: string;
  commandStatus?: string;
  commandLabel?: string;
}
