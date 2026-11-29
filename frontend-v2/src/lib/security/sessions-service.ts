import { apiFetch } from '@/lib/api/client';

export type OwnerSecuritySession = {
  id: number;
  clientType?: string | null;
  platform?: string | null;
  trustedDeviceId?: number | null;
  status?: string | null;
  createdAt?: string | null;
  lastSeenAt?: string | null;
  expiresAt?: string | null;
  revokedAt?: string | null;
  currentSession: boolean;
};

export const ownerSecuritySessionsService = {
  async list(): Promise<OwnerSecuritySession[]> {
    const response = await apiFetch<unknown>('/api/owner/security/sessions');
    if (!Array.isArray(response)) throw new Error('Session data is unavailable.');
    return response as OwnerSecuritySession[];
  },
  async revoke(id: number): Promise<void> {
    await apiFetch(`/api/owner/security/sessions/${encodeURIComponent(String(id))}`, { method: 'DELETE' });
  },
  async revokeOthers(): Promise<void> {
    await apiFetch('/api/owner/security/sessions/revoke-others', { method: 'POST', body: JSON.stringify({}) });
  },
};
