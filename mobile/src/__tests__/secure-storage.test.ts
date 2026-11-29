import { SecureStorageService } from '../storage/secure-storage';
import { SessionData } from '../storage/types';

describe('SecureStorageService', () => {
  let storage: SecureStorageService;

  beforeEach(() => {
    storage = new SecureStorageService();
  });

  it('stores and retrieves session data using allowed credential keys only', async () => {
    const session: SessionData = {
      accessToken: 'test-token-xyz',
      refreshToken: 'test-refresh-abc',
      trustedDeviceId: 42,
    };

    await storage.setSession(session);
    const retrieved = await storage.getSession();

    expect(retrieved).not.toBeNull();
    expect(retrieved?.accessToken).toBe('test-token-xyz');
    expect(retrieved?.refreshToken).toBe('test-refresh-abc');
    expect(retrieved?.trustedDeviceId).toBe(42);

    // Profile fields must NOT be present on retrieved session
    expect((retrieved as any)?.email).toBeUndefined();
    expect((retrieved as any)?.role).toBeUndefined();
    expect((retrieved as any)?.firstName).toBeUndefined();
  });

  it('retrieves access token directly from jwt_access_token', async () => {
    const session: SessionData = {
      accessToken: 'auth-jwt-12345',
      trustedDeviceId: 10,
    };

    await storage.setSession(session);
    const token = await storage.getAccessToken();

    expect(token).toBe('auth-jwt-12345');
  });

  it('clears session securely', async () => {
    const session: SessionData = {
      accessToken: 'token-to-delete',
      trustedDeviceId: 99,
    };

    await storage.setSession(session);
    await storage.clearSession();

    const retrieved = await storage.getSession();
    const token = await storage.getAccessToken();

    expect(retrieved).toBeNull();
    expect(token).toBeNull();
  });

  it('permits authorized security keys only', async () => {
    await storage.setItem('jwt_access_token', 'token-val');
    const val = await storage.getItem('jwt_access_token');
    expect(val).toBe('token-val');

    await storage.deleteItem('jwt_access_token');
    const deletedVal = await storage.getItem('jwt_access_token');
    expect(deletedVal).toBeNull();
  });

  it('rejects forbidden business cache key owner_profile_cache', async () => {
    await expect(
      storage.setItem('owner_profile_cache' as any, 'cached-profile-data')
    ).rejects.toThrow(/Unauthorized secure storage key: "owner_profile_cache"/);
  });

  it('rejects forbidden UI state key active_property_id', async () => {
    await expect(
      storage.setItem('active_property_id' as any, '4')
    ).rejects.toThrow(/Unauthorized secure storage key: "active_property_id"/);
  });

  it('rejects forbidden profile cache key secure_session_profile', async () => {
    await expect(
      storage.setItem('secure_session_profile' as any, 'profile-data')
    ).rejects.toThrow(/Unauthorized secure storage key: "secure_session_profile"/);
  });
});

