import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '@/lib/api/client';
import { ownerProfileService } from './profile-service';
import { ownerSecuritySessionsService } from '@/lib/security/sessions-service';

vi.mock('@/lib/api/client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api/client')>('@/lib/api/client');
  return { ...actual, apiFetch: vi.fn() };
});

const fetchMock = vi.mocked(apiFetch);

describe('M8-R6 Owner profile and security session contracts', () => {
  beforeEach(() => vi.resetAllMocks());

  it('unwraps the principal-scoped profile response without exposing a writable identity field', async () => {
    fetchMock.mockResolvedValue({ data: { id: 7, displayName: 'Owner A', email: 'owner@example.com', role: 'VIP_OWNER' } });

    await expect(ownerProfileService.getOwnerProfile()).resolves.toMatchObject({ id: '7', displayName: 'Owner A', role: 'VIP_OWNER' });
    expect(fetchMock).toHaveBeenCalledWith('/api/owner/profile');
  });

  it('uses the supported PATCH allow-list shape for profile updates', async () => {
    fetchMock.mockResolvedValue({ id: 7, email: 'owner@example.com', firstName: 'Updated' });

    await ownerProfileService.updateOwnerProfile({ firstName: 'Updated', phone: '+212600000000' });
    expect(fetchMock).toHaveBeenCalledWith('/api/owner/profile', {
      method: 'PATCH',
      body: JSON.stringify({ firstName: 'Updated', phone: '+212600000000' }),
    });
  });

  it('rejects an invalid profile payload instead of rendering a fabricated account', async () => {
    fetchMock.mockResolvedValue({ displayName: 'Missing identity' });
    await expect(ownerProfileService.getOwnerProfile()).rejects.toThrow('Profile data is unavailable.');
  });

  it('reads server sessions and uses the canonical session routes for mutations', async () => {
    fetchMock.mockResolvedValueOnce([{ id: 11, currentSession: true, platform: 'IOS' }]);
    await expect(ownerSecuritySessionsService.list()).resolves.toEqual([{ id: 11, currentSession: true, platform: 'IOS' }]);

    await ownerSecuritySessionsService.revoke(12);
    expect(fetchMock).toHaveBeenLastCalledWith('/api/owner/security/sessions/12', { method: 'DELETE' });

    await ownerSecuritySessionsService.revokeOthers();
    expect(fetchMock).toHaveBeenLastCalledWith('/api/owner/security/sessions/revoke-others', { method: 'POST', body: JSON.stringify({}) });
  });

  it('fails closed when the sessions endpoint does not return a collection', async () => {
    fetchMock.mockResolvedValue({ data: [] });
    await expect(ownerSecuritySessionsService.list()).rejects.toThrow('Session data is unavailable.');
  });
});
