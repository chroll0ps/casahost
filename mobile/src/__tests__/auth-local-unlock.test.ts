/**
 * CASAHOST Owner Mobile — M2 Local Unlock Tests (M2-L1 to M2-L5)
 */

import { useAuthStore } from '../auth/auth-store';
import { secureStorage } from '../storage/secure-storage';
import { clearLocalUnlockPin, setLocalUnlockPin, derivePinVerifier } from '../storage/local-pin';
import { apiClient } from '../api/client';
import * as LocalAuthentication from 'expo-local-authentication';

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

describe('M2 Local Unlock Tests (M2-L1 to M2-L5)', () => {
  jest.setTimeout(15000);
  const mockGet = apiClient.get as jest.Mock;
  const mockPost = apiClient.post as jest.Mock;

  beforeEach(async () => {
    jest.clearAllMocks();
    await clearLocalUnlockPin();
    useAuthStore.setState({
      sessionState: 'LOCKED',
      user: { id: 10, email: 'owner@casahost.com', role: 'OWNER' },
      error: null,
      isBiometricsAvailable: true,
      serverSessionStatus: 'IDLE',
    });
  });

  it('M2-L1: correct local PIN -> transitions to UNLOCKED', async () => {
    await setLocalUnlockPin('123456');

    const result = await useAuthStore.getState().unlockWithPin('123456');

    expect(result).toBe(true);
    expect(useAuthStore.getState().sessionState).toBe('UNLOCKED');
    expect(useAuthStore.getState().error).toBeNull();
  });

  it('M2-L2: incorrect local PIN -> stays LOCKED and sets error', async () => {
    await setLocalUnlockPin('123456');

    const result = await useAuthStore.getState().unlockWithPin('999999');

    expect(result).toBe(false);
    expect(useAuthStore.getState().sessionState).toBe('LOCKED');
    expect(useAuthStore.getState().error).toBe('Incorrect PIN. Please try again.');
  });

  it('M2-L3: local PIN is never sent to backend', async () => {
    await setLocalUnlockPin('654321');

    await useAuthStore.getState().unlockWithPin('654321');

    // Verify zero calls made to apiClient during local unlock
    expect(apiClient.post).not.toHaveBeenCalled();
    expect(apiClient.get).not.toHaveBeenCalled();
  });

  it('M2-L4: forgot PIN -> clears local unlock credentials and stored session, routes to NO_SESSION', async () => {
    await setLocalUnlockPin('112233');
    await secureStorage.setSession({
      accessToken: 'token',
    });

    await useAuthStore.getState().forgotLocalPin();

    const state = useAuthStore.getState();
    expect(state.sessionState).toBe('NO_SESSION');
    expect(state.user).toBeNull();

    // Verify local PIN salt & verifier removed
    const salt = await secureStorage.getItem('local_pin_salt');
    const verifier = await secureStorage.getItem('local_pin_verifier');
    const session = await secureStorage.getSession();

    expect(salt).toBeNull();
    expect(verifier).toBeNull();
    expect(session).toBeNull();
  });

  it('M2-L5: biometric success -> unlocks local gate without server calls', async () => {
    const mockAuth = LocalAuthentication.authenticateAsync as jest.Mock;
    mockAuth.mockResolvedValueOnce({ success: true });

    const result = await useAuthStore.getState().unlockWithBiometrics();

    expect(result).toBe(true);
    expect(useAuthStore.getState().sessionState).toBe('UNLOCKED');
    expect(apiClient.post).not.toHaveBeenCalled();
  });

  it('M8-R5E.4: valid PIN with a prevalidated session skips /me and recovery login', async () => {
    await setLocalUnlockPin('004281');
    await secureStorage.setSession({ accessToken: 'active-session-token' });
    useAuthStore.setState({ serverSessionStatus: 'VALID' });

    await expect(useAuthStore.getState().unlockWithPin('004281')).resolves.toBe(true);

    expect(mockGet).not.toHaveBeenCalled();
    expect(mockPost).not.toHaveBeenCalled();
    expect(useAuthStore.getState().sessionState).toBe('UNLOCKED');
  });

  it('M8-R5E.4: valid PIN with an invalid session performs one recovery login', async () => {
    await setLocalUnlockPin('004281');
    await secureStorage.setSession({ accessToken: 'expired-session-token' });
    await secureStorage.setItem('remembered_owner_email', 'owner@casahost.com');
    await secureStorage.setItem('registered_device_id', 'dev_test_installation');
    useAuthStore.setState({ serverSessionStatus: 'INVALID' });
    mockGet.mockRejectedValueOnce({ statusCode: 401 });
    mockPost.mockResolvedValueOnce({
      token: 'recovered-access-token',
      refreshToken: 'recovered-refresh-token',
      trustedDeviceId: 42,
      user: { id: 10, email: 'owner@casahost.com', role: 'OWNER' },
    });

    await expect(useAuthStore.getState().unlockWithPin('004281')).resolves.toBe(true);

    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledWith('/api/auth/owner/login', {
      email: 'owner@casahost.com',
      pin: '004281',
      credentialFingerprint: 'dev_test_installation',
    });
    expect(useAuthStore.getState().sessionState).toBe('UNLOCKED');
  });

  it('preserves a recovery timeout instead of reporting an incorrect PIN', async () => {
    await setLocalUnlockPin('004281');
    await secureStorage.setSession({ accessToken: 'expired-session-token' });
    await secureStorage.setItem('remembered_owner_email', 'owner@casahost.com');
    await secureStorage.setItem('registered_device_id', 'dev_test_installation');
    useAuthStore.setState({ serverSessionStatus: 'INVALID' });
    mockGet.mockRejectedValueOnce({ statusCode: 401 });
    mockPost.mockRejectedValueOnce({
      code: 'TIMEOUT',
      message: 'The request took too long to complete. Please check your connection and try again.',
    });

    await expect(useAuthStore.getState().unlockWithPin('004281')).resolves.toBe(false);

    expect(useAuthStore.getState().sessionState).toBe('LOCKED');
    expect(useAuthStore.getState().error).toContain('request took too long');
    expect(useAuthStore.getState().error).not.toBe('Incorrect PIN. Please try again.');
  });

  it('M8-R5F.1: new local PIN enrollment uses a device-bound HMAC verifier', async () => {
    await setLocalUnlockPin('004281');

    const verifier = await secureStorage.getItem('local_pin_verifier');
    const deviceSecret = await secureStorage.getItem('local_pin_device_secret');

    expect(verifier).toMatch(/^hmac-v1:[0-9a-f]{64}$/);
    expect(deviceSecret).toMatch(/^[0-9a-f]{64}$/);
    expect(verifier).not.toContain('004281');
    await expect(useAuthStore.getState().unlockWithPin('004281')).resolves.toBe(true);
  });

  it('M8-R5F.1: a successful legacy PBKDF2 verification upgrades once, but a wrong PIN does not', async () => {
    const legacySalt = '00112233445566778899aabbccddeeff';
    const legacyVerifier = await derivePinVerifier('004281', legacySalt);
    await secureStorage.setItem('local_pin_salt', legacySalt);
    await secureStorage.setItem('local_pin_verifier', legacyVerifier);

    await expect(useAuthStore.getState().unlockWithPin('999999')).resolves.toBe(false);
    expect(await secureStorage.getItem('local_pin_device_secret')).toBeNull();

    await expect(useAuthStore.getState().unlockWithPin('004281')).resolves.toBe(true);
    expect(await secureStorage.getItem('local_pin_verifier')).toMatch(/^hmac-v1:/);
    expect(await secureStorage.getItem('local_pin_salt')).toBeNull();
  });
});
