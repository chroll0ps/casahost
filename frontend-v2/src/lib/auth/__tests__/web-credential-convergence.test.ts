import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '@/lib/stores/useAuthStore';

let apiFetch: typeof import('@/lib/api/client').apiFetch;
let clearLegacyAuthStorage: typeof import('@/lib/api/client').clearLegacyAuthStorage;
let useAuthStore: typeof import('@/lib/stores/useAuthStore').useAuthStore;

async function loadAuthModules() {
  process.env.NEXT_PUBLIC_API_URL = 'http://localhost:8085';
  ({ apiFetch, clearLegacyAuthStorage } = await import('@/lib/api/client'));
  ({ useAuthStore } = await import('@/lib/stores/useAuthStore'));
}

const owner: AuthenticatedUser = {
  id: 'owner-a',
  name: 'Owner A',
  email: 'owner-a@example.com',
  role: 'owner',
};

describe('M8-R2A Owner Web credential convergence', () => {
  beforeAll(loadAuthModules);

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    document.cookie = 'XSRF-TOKEN=csrf-proof; path=/';
    useAuthStore.setState({
      isAuthenticated: false,
      user: undefined,
      context: { userId: '', tenantId: '', memberships: [], permissions: [] },
    });
    vi.restoreAllMocks();
  });

  it('always uses cookie credentials and never builds a bearer header from storage', async () => {
    localStorage.setItem('casahost-token', 'legacy-bearer-token');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ok: true }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await apiFetch('/api/auth/me');

    const [, request] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = new Headers(request.headers);
    expect(request.credentials).toBe('include');
    expect(headers.has('Authorization')).toBe(false);
  });

  it('adds the existing XSRF cookie to cookie-authenticated mutations', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 204,
      text: async () => '',
    });
    vi.stubGlobal('fetch', fetchMock);

    await apiFetch('/api/auth/logout', { method: 'POST' });

    const [, request] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = new Headers(request.headers);
    expect(request.credentials).toBe('include');
    expect(headers.get('X-XSRF-TOKEN')).toBe('csrf-proof');
  });

  it('advertises JSON for the temporary pairing challenge body', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        challengeId: 'ch-temp',
        qrPayload: 'casahost://auth/web/temporary/ch-temp',
        browserToken: 'browser-authority',
        expiresAt: '2026-09-14T01:00:00',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await apiFetch('/api/auth/owner/challenges', {
      method: 'POST',
      body: JSON.stringify({ mode: 'TEMPORARY_CODE' }),
    });

    const [, request] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = new Headers(request.headers);
    expect(headers.get('Content-Type')).toBe('application/json');
  });

  it('clears historical token and persisted auth keys without touching unrelated UI state', () => {
    localStorage.setItem('casahost-token', 'old-token');
    localStorage.setItem('casahost-user', JSON.stringify(owner));
    localStorage.setItem('casahost-auth-storage', JSON.stringify({ state: { token: 'old-token' }, version: 1 }));
    localStorage.setItem('casahost-selected-property-id', 'property-a');
    clearLegacyAuthStorage();

    expect(localStorage.getItem('casahost-token')).toBeNull();
    expect(localStorage.getItem('casahost-user')).toBeNull();
    expect(localStorage.getItem('casahost-auth-storage')).toBeNull();
    expect(localStorage.getItem('casahost-selected-property-id')).toBe('property-a');
  });

  it('removes historical credentials during auth-store hydration', async () => {
    localStorage.setItem('casahost-token', 'old-token');
    localStorage.setItem('casahost-user', JSON.stringify(owner));
    localStorage.setItem('casahost-auth-storage', JSON.stringify({ state: { token: 'old-token' }, version: 1 }));

    await useAuthStore.persist.rehydrate();

    expect(localStorage.getItem('casahost-token')).toBeNull();
    expect(localStorage.getItem('casahost-user')).toBeNull();
    expect(localStorage.getItem('casahost-auth-storage')).toBeNull();
  });

  it('keeps the auth store free of bearer authority', () => {
    useAuthStore.getState().login({ user: owner });

    expect(useAuthStore.getState()).not.toHaveProperty('token');
    expect(localStorage.getItem('casahost-token')).toBeNull();
    const persisted = JSON.parse(localStorage.getItem('casahost-owner-ui-state') ?? '{}') as { state?: Record<string, unknown> };
    expect(persisted.state?.token).toBeUndefined();
    expect(persisted.state?.user).toEqual(owner);
  });
});
