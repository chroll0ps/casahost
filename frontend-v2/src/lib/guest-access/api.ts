import { apiFetch, extractApiArray, extractApiData } from '@/lib/api/client';

export type GuestStatus = 'ACTIVE' | 'ARCHIVED';
export type AccessPassStatus = 'SCHEDULED' | 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'EXHAUSTED';
export type CredentialType = 'PIN' | 'QR';
export type CredentialStatus = 'ACTIVE' | 'REVOKED';
export type AccessDecision = 'GRANTED' | 'DENIED';

export type Guest = {
  id: number;
  propertyId: number;
  displayName: string;
  email?: string | null;
  phone?: string | null;
  status: GuestStatus;
  notes?: string | null;
  createdAt?: string;
  updatedAt?: string;
  archivedAt?: string | null;
};

export type AccessPoint = {
  id: number;
  propertyId: number;
  roomId?: number | null;
  deviceId?: number | null;
  displayName: string;
  type: string;
  active: boolean;
  createdAt?: string;
  updatedAt?: string;
};

export type AccessPass = {
  id: number;
  propertyId: number;
  guest: Guest;
  validFrom: string;
  validUntil: string;
  maxUses?: number | null;
  usesConsumed: number;
  effectiveStatus: AccessPassStatus;
  accessPointCount?: number;
  accessPoints?: AccessPoint[];
  revokedAt?: string | null;
  revokedByUserId?: number | null;
  revocationReason?: string | null;
  createdAt?: string;
  updatedAt?: string;
  version?: number;
};

export type AccessCredential = {
  id: number;
  propertyId: number;
  accessPassId: number;
  type: CredentialType;
  status: CredentialStatus;
  publicIdentifier: string;
  createdByUserId?: number;
  createdAt?: string;
  revokedAt?: string | null;
  revokedByUserId?: number | null;
  revocationReason?: string | null;
  lockedUntil?: string | null;
};

export type AccessAttempt = {
  id: number;
  propertyId?: number;
  accessPointId: number;
  accessPoint?: AccessPoint | null;
  guestId?: number | null;
  guest?: Guest | null;
  accessPassId?: number | null;
  attemptedAt: string;
  decision: AccessDecision;
  denialReason?: string | null;
  physicalOutcome?: string | null;
  accessRequestId?: string;
  correlationId?: string | null;
  completedAt?: string | null;
  createdAt?: string;
};

export type Page<T> = {
  content: T[];
  totalElements?: number;
  totalPages?: number;
  number?: number;
  size?: number;
};

function data<T>(body: unknown): T { return extractApiData<T>(body); }
function list<T>(body: unknown): T[] { return extractApiArray<T>(body); }

export const guestAccessApi = {
  async guests(propertyId: string, params?: { status?: GuestStatus; limit?: number }) {
    const search = new URLSearchParams();
    if (params?.status) search.set('status', params.status);
    if (params?.limit) search.set('limit', String(params.limit));
    return list<Guest>(await apiFetch(`/api/owner/properties/${propertyId}/guests${search.size ? `?${search}` : ''}`));
  },
  async guest(propertyId: string, guestId: string) { return data<Guest>(await apiFetch(`/api/owner/properties/${propertyId}/guests/${guestId}`)); },
  async createGuest(propertyId: string, body: Pick<Guest, 'displayName' | 'email' | 'phone' | 'notes'>) {
    return data<Guest>(await apiFetch(`/api/owner/properties/${propertyId}/guests`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
  },
  async updateGuest(propertyId: string, guestId: string, body: Partial<Pick<Guest, 'displayName' | 'email' | 'phone' | 'notes'>>) {
    return data<Guest>(await apiFetch(`/api/owner/properties/${propertyId}/guests/${guestId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
  },
  async archiveGuest(propertyId: string, guestId: string) {
    return data<Guest>(await apiFetch(`/api/owner/properties/${propertyId}/guests/${guestId}/archive`, { method: 'POST' }));
  },
  async passes(propertyId: string, limit = 100) {
    return list<AccessPass>(await apiFetch(`/api/owner/properties/${propertyId}/access-passes?limit=${limit}`));
  },
  async pass(propertyId: string, passId: string) { return data<AccessPass>(await apiFetch(`/api/owner/properties/${propertyId}/access-passes/${passId}`)); },
  async createPass(propertyId: string, body: { guestId: number; validFrom: string; validUntil: string; maxUses?: number | null; accessPointIds: number[] }) {
    return data<AccessPass>(await apiFetch(`/api/owner/properties/${propertyId}/access-passes`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
  },
  async updatePass(propertyId: string, passId: string, body: Partial<{ validFrom: string; validUntil: string; maxUses: number | null; accessPointIds: number[] }>) {
    return data<AccessPass>(await apiFetch(`/api/owner/properties/${propertyId}/access-passes/${passId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
  },
  async revokePass(propertyId: string, passId: string, reason?: string) {
    return data<AccessPass>(await apiFetch(`/api/owner/properties/${propertyId}/access-passes/${passId}/revoke`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(reason ? { reason } : {}) }));
  },
  async accessPoints(propertyId: string) { return list<AccessPoint>(await apiFetch(`/api/owner/properties/${propertyId}/access-points?limit=200`)); },
  async credentials(propertyId: string, passId: string, page = 0, limit = 50) {
    return data<Page<AccessCredential>>(await apiFetch(`/api/owner/properties/${propertyId}/access-passes/${passId}/credentials?page=${page}&limit=${limit}`));
  },
  async createPin(propertyId: string, passId: string) {
    return data<AccessCredential & { oneTimePin: string }>(await apiFetch(`/api/owner/properties/${propertyId}/access-passes/${passId}/credentials/pin`, { method: 'POST' }));
  },
  async createQr(propertyId: string, passId: string) {
    return data<AccessCredential & { qrPresentation: string }>(await apiFetch(`/api/owner/properties/${propertyId}/access-passes/${passId}/credentials/qr`, { method: 'POST' }));
  },
  async revokeCredential(propertyId: string, passId: string, credentialId: string, reason?: string) {
    return data<AccessCredential>(await apiFetch(`/api/owner/properties/${propertyId}/access-passes/${passId}/credentials/${credentialId}/revoke`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(reason ? { reason } : {}) }));
  },
  async rotateCredential(propertyId: string, passId: string, credentialId: string) {
    return data<AccessCredential & { oneTimePin?: string; qrPresentation?: string }>(await apiFetch(`/api/owner/properties/${propertyId}/access-passes/${passId}/credentials/${credentialId}/rotate`, { method: 'POST' }));
  },
  async attempts(propertyId: string, params?: { page?: number; limit?: number; decision?: AccessDecision; denialReason?: string; guestId?: number; accessPointId?: number; from?: string; to?: string }) {
    const search = new URLSearchParams({ page: String(params?.page ?? 0), limit: String(params?.limit ?? 25) });
    Object.entries(params ?? {}).forEach(([key, value]) => { if (value !== undefined && key !== 'page' && key !== 'limit') search.set(key, String(value)); });
    return data<Page<AccessAttempt>>(await apiFetch(`/api/owner/properties/${propertyId}/access-attempts?${search}`));
  },
  async attempt(propertyId: string, attemptId: string) { return data<AccessAttempt>(await apiFetch(`/api/owner/properties/${propertyId}/access-attempts/${attemptId}`)); },
};

export function formatDate(value?: string | null, withTime = false): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}) }).format(date);
}

export function formatRange(from?: string, until?: string): string { return `${formatDate(from)} – ${formatDate(until)}`; }
