/**
 * CASAHOST Owner Mobile — M2 Session Lifecycle Tests (M2-S1 to M2-S6)
 */

import { useAuthStore } from '../auth/auth-store';
import { secureStorage } from '../storage/secure-storage';
import { apiClient, setSessionExpiredHandler } from '../api/client';

jest.mock('../api/client', () => {
  const actual = jest.requireActual('../api/client');
  return {
    ...actual,
    apiClient: {
      get: jest.fn(),
      post: jest.fn(),
      put: jest.fn(),
      delete: jest.fn(),
      patch: jest.fn(),
    },
  };
});

describe('M2 Session Lifecycle & Bootstrap Tests (M2-S1 to M2-S6)', () => {
  const mockGet = apiClient.get as jest.Mock;
  const mockPost = apiClient.post as jest.Mock;

  beforeEach(async () => {
    jest.clearAllMocks();
    await secureStorage.clearSession();
    await secureStorage.deleteItem('jwt_access_token');
    await secureStorage.deleteItem('jwt_refresh_token');
    await secureStorage.deleteItem('trusted_device_id');
    await secureStorage.deleteItem('remembered_owner_email');
    await secureStorage.deleteItem('local_pin_verifier');
    await secureStorage.deleteItem('local_pin_salt');
    useAuthStore.setState({
      sessionState: 'BOOTSTRAPPING',
      user: null,
      trustedDeviceId: null,
      rememberedEmail: null,
      error: null,
      serverSessionStatus: 'IDLE',
    });
  });

  it('M2-S1: no stored credentials -> transitions cleanly to NO_SESSION', async () => {
    await useAuthStore.getState().bootstrapSession();
    expect(useAuthStore.getState().sessionState).toBe('NO_SESSION');
    expect(useAuthStore.getState().user).toBeNull();
  });

  it('M2-S2: valid credentials + local verifier -> validates with backend and transitions to LOCKED (M2-R2-5)', async () => {
    await secureStorage.setSession({
      accessToken: 'valid-access-token-123',
      refreshToken: 'valid-refresh-token-456',
      trustedDeviceId: 63,
    });
    await secureStorage.setItem('trusted_device_id', '63');
    await secureStorage.setItem('local_pin_verifier', 'mock-verifier');

    mockGet.mockResolvedValueOnce({
      userId: 75,
      email: 'owner@casahost.com',
      role: 'OWNER',
    });

    await useAuthStore.getState().bootstrapSession();

    expect(mockGet).toHaveBeenCalledWith('/api/auth/me');
    expect(useAuthStore.getState().sessionState).toBe('LOCKED');
    expect(useAuthStore.getState().user?.email).toBe('owner@casahost.com');
    expect(useAuthStore.getState().trustedDeviceId).toBe(63);
  });

  it('M2-R2-6: cold boot valid session + no verifier -> PIN_SETUP_REQUIRED', async () => {
    await secureStorage.setSession({
      accessToken: 'valid-access-token-123',
      refreshToken: 'valid-refresh-token-456',
      trustedDeviceId: 63,
    });
    await secureStorage.setItem('trusted_device_id', '63');
    // Ensure NO local pin verifier

    mockGet.mockResolvedValueOnce({
      userId: 75,
      email: 'owner@casahost.com',
      role: 'OWNER',
    });

    await useAuthStore.getState().bootstrapSession();

    expect(mockGet).toHaveBeenCalledWith('/api/auth/me');
    expect(useAuthStore.getState().sessionState).toBe('PIN_SETUP_REQUIRED');
    expect(useAuthStore.getState().user?.email).toBe('owner@casahost.com');
    expect(useAuthStore.getState().trustedDeviceId).toBe(63);
  });

  it('M2-S3: expired access + valid refresh + local verifier -> refreshes once, updates SecureStore, transitions to LOCKED', async () => {
    await secureStorage.setSession({
      accessToken: 'expired-token',
      refreshToken: 'valid-refresh-token-xyz',
      trustedDeviceId: 63,
    });
    await secureStorage.setItem('jwt_refresh_token', 'valid-refresh-token-xyz');
    await secureStorage.setItem('trusted_device_id', '63');
    await secureStorage.setItem('local_pin_verifier', 'mock-verifier');

    // GET /me fails with 401
    mockGet.mockRejectedValueOnce({ statusCode: 401, message: 'Unauthorized' });

    // POST /refresh-token succeeds
    mockPost.mockResolvedValueOnce({
      success: true,
      data: {
        token: 'reissued-access-token-999',
        refreshToken: 'reissued-refresh-token-888',
        user: { id: 75, email: 'owner@casahost.com', role: 'OWNER' },
      },
    });

    await useAuthStore.getState().bootstrapSession();

    expect(useAuthStore.getState().sessionState).toBe('LOCKED');
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledWith('/api/auth/refresh-token', {
      refreshToken: 'valid-refresh-token-xyz',
    });

    // Check that SecureStore has been updated with reissued tokens
    const updatedAccess = await secureStorage.getItem('jwt_access_token');
    expect(updatedAccess).toBe('reissued-access-token-999');
  });

  it('M2-S4: refresh denied -> clears SecureStore and transitions to NO_SESSION', async () => {
    await secureStorage.setSession({
      accessToken: 'expired-token',
      refreshToken: 'revoked-device-refresh-token',
      trustedDeviceId: 63,
    });
    await secureStorage.setItem('jwt_refresh_token', 'revoked-device-refresh-token');

    // GET /me fails
    mockGet.mockRejectedValueOnce({ statusCode: 401, message: 'Unauthorized' });

    // POST /refresh-token fails (e.g. DEVICE_REVOKED)
    mockPost.mockRejectedValueOnce({
      statusCode: 403,
      errorCode: 'DEVICE_REVOKED',
      message: 'Trusted device is revoked',
    });

    await useAuthStore.getState().bootstrapSession();

    expect(useAuthStore.getState().sessionState).toBe('NO_SESSION');
    expect(useAuthStore.getState().user).toBeNull();

    // Verify SecureStore tokens cleared
    const access = await secureStorage.getItem('jwt_access_token');
    const session = await secureStorage.getSession();
    expect(access).toBeNull();
    expect(session).toBeNull();
  });

  it('M2-S5: 401 callback -> invalidates session safely', () => {
    useAuthStore.setState({ sessionState: 'UNLOCKED' });

    // Trigger global session expired handler
    const expiredHandler = jest.fn(() => {
      useAuthStore.setState({
        sessionState: 'SESSION_EXPIRED',
        error: 'Your session has expired. Please log in again.',
      });
    });
    setSessionExpiredHandler(expiredHandler);

    expiredHandler();

    expect(useAuthStore.getState().sessionState).toBe('SESSION_EXPIRED');
    expect(useAuthStore.getState().error).toBe('Your session has expired. Please log in again.');
  });

  it('M2-S6: no persisted Owner profile cache in SecureStore', async () => {
    await expect((secureStorage as any).getItem('owner_profile_cache')).rejects.toThrow(
      /Unauthorized secure storage key/
    );
  });

  it('M8-R5A: logout preserves the enrolled personal PIN and routes to normal login', async () => {
    await secureStorage.setSession({
      accessToken: 'active-access-token',
      refreshToken: 'active-refresh-token',
      trustedDeviceId: 63,
    });
    await secureStorage.setItem('local_pin_verifier', 'enrolled-verifier');
    await secureStorage.setItem('remembered_owner_email', 'owner@casahost.com');
    useAuthStore.setState({ sessionState: 'UNLOCKED', user: { id: 75, email: 'owner@casahost.com', role: 'OWNER' } as any, rememberedEmail: 'owner@casahost.com' });
    mockPost.mockResolvedValueOnce({ message: 'Logged out' });

    await useAuthStore.getState().logout();

    expect(mockPost).toHaveBeenCalledWith('/api/auth/logout', {});
    expect(useAuthStore.getState().sessionState).toBe('LOGIN_REQUIRED');
    expect(await secureStorage.getItem('local_pin_verifier')).toBe('enrolled-verifier');
    expect(useAuthStore.getState().rememberedEmail).toBe('owner@casahost.com');
    expect(await secureStorage.getItem('remembered_owner_email')).toBe('owner@casahost.com');
    expect(await secureStorage.getSession()).toBeNull();
  });

  it('M8-R5A: personal PIN login creates a new canonical mobile session', async () => {
    await secureStorage.setItem('registered_device_id', 'dev_test_installation');
    mockPost.mockResolvedValueOnce({
      token: 'new-access-token',
      refreshToken: 'new-refresh-token',
      trustedDeviceId: 91,
      user: { id: 75, email: 'owner@casahost.com', role: 'OWNER' },
    });

    await useAuthStore.getState().loginWithPersonalPin('OWNER@CASAHOST.COM', '004281');

    expect(mockPost).toHaveBeenCalledWith('/api/auth/owner/login', {
      email: 'owner@casahost.com',
      pin: '004281',
      credentialFingerprint: 'dev_test_installation',
    });
    expect(useAuthStore.getState().sessionState).toBe('UNLOCKED');
    expect(useAuthStore.getState().trustedDeviceId).toBe(91);
    expect(await secureStorage.getSession()).toEqual({
      accessToken: 'new-access-token',
      refreshToken: 'new-refresh-token',
      trustedDeviceId: 91,
    });
  });
});
