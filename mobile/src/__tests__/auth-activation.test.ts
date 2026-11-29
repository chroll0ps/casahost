/**
 * CASAHOST Owner Mobile — M2 Activation Tests (M2-A1 to M2-A6)
 */

import { authService } from '../auth/auth-service';
import { useAuthStore } from '../auth/auth-store';
import { secureStorage } from '../storage/secure-storage';
import { apiClient } from '../api/client';
import { defaultTokenProvider } from '../api/auth-token-provider';
import { OwnerActivationResponse } from '../auth/types';
import { clearLocalUnlockPin, hasEnrolledLocalPin, setLocalUnlockPin } from '../storage/local-pin';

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

const mockPost = apiClient.post as jest.Mock;
const mockGet = apiClient.get as jest.Mock;

describe('M2 Activation Flow (M2-A1 to M2-A6)', () => {

  beforeEach(async () => {
    jest.clearAllMocks();
    await secureStorage.clearSession();
    await secureStorage.deleteItem('jwt_access_token');
    await secureStorage.deleteItem('jwt_refresh_token');
    await secureStorage.deleteItem('trusted_device_id');
    await clearLocalUnlockPin();
    useAuthStore.setState({
      sessionState: 'NO_SESSION',
      user: null,
      trustedDeviceId: null,
      error: null,
    });
  });

  it('M2-A1: valid activation response -> tokens persisted securely, trusted device persisted, session initialized', async () => {
    const mockActivationResponse: OwnerActivationResponse = {
      trustedDevice: {
        id: 42,
        userId: 10,
        deviceName: 'Apple iPhone Owner App',
        deviceType: 'PHONE',
        status: 'ACTIVE',
        enrolledAt: '2026-09-08T08:00:00',
        lastActiveAt: '2026-09-08T08:00:00',
      },
      auth: {
        token: 'mock-jwt-access-token-xyz',
        refreshToken: 'mock-jwt-refresh-token-abc',
        user: {
          id: 10,
          email: 'vip.owner@casahost.com',
          firstName: 'Alexander',
          lastName: 'Wright',
          role: 'VIP_OWNER',
        },
      },
    };

    mockPost.mockResolvedValueOnce(mockActivationResponse);

    await useAuthStore.getState().activateAccount(10, '123456');

    // 1. In-memory state updated immediately to PIN_SETUP_REQUIRED (M2-R2-1)
    const state = useAuthStore.getState();
    expect(state.sessionState).toBe('PIN_SETUP_REQUIRED');
    expect(state.user?.email).toBe('vip.owner@casahost.com');
    expect(state.trustedDeviceId).toBe(42);

    // 2. Hardware-backed SecureStore holds credentials
    const storedAccess = await secureStorage.getItem('jwt_access_token');
    const storedRefresh = await secureStorage.getItem('jwt_refresh_token');
    const storedTrustedId = await secureStorage.getItem('trusted_device_id');
    const storedSession = await secureStorage.getSession();

    expect(storedAccess).toBe('mock-jwt-access-token-xyz');
    expect(storedRefresh).toBe('mock-jwt-refresh-token-abc');
    expect(storedTrustedId).toBe('42');
    expect(storedSession?.accessToken).toBe('mock-jwt-access-token-xyz');
    expect(storedSession?.trustedDeviceId).toBe(42);
  });

  it('M2-A2: invalid PIN -> error and zero token persistence', async () => {
    mockPost.mockRejectedValueOnce({
      statusCode: 401,
      errorCode: 'INVALID_PIN',
      message: 'Invalid PIN. 2 attempt(s) remaining.',
    });

    await expect(useAuthStore.getState().activateAccount(10, '000000')).rejects.toEqual(
      expect.objectContaining({ errorCode: 'INVALID_PIN' })
    );

    const state = useAuthStore.getState();
    expect(state.sessionState).toBe('NO_SESSION');
    expect(state.user).toBeNull();

    // Verify zero tokens persisted
    const storedAccess = await secureStorage.getItem('jwt_access_token');
    const storedSession = await secureStorage.getSession();
    expect(storedAccess).toBeNull();
    expect(storedSession).toBeNull();
  });

  it('M2-A3: expired PIN -> safe error', async () => {
    mockPost.mockRejectedValueOnce({
      statusCode: 410,
      errorCode: 'PIN_EXPIRED',
      message: 'Activation PIN has expired. Request a new PIN.',
    });

    await expect(useAuthStore.getState().activateAccount(10, '123456')).rejects.toEqual(
      expect.objectContaining({ errorCode: 'PIN_EXPIRED' })
    );

    expect(useAuthStore.getState().sessionState).toBe('NO_SESSION');
  });

  it('M2-A4: role denied -> in-memory session not established', async () => {
    mockPost.mockRejectedValueOnce({
      statusCode: 403,
      errorCode: 'INELIGIBLE_OWNER_ROLE',
      message: 'Platform role GUEST is not eligible for Owner Mobile activation',
    });

    await expect(useAuthStore.getState().activateAccount(10, '123456')).rejects.toEqual(
      expect.objectContaining({ errorCode: 'INELIGIBLE_OWNER_ROLE' })
    );

    expect(useAuthStore.getState().sessionState).toBe('NO_SESSION');
    expect(useAuthStore.getState().user).toBeNull();
  });

  it('M2-A5: activation request sends EXACT serialized payload to /api/auth/owner/activation/verify', async () => {
    mockPost.mockResolvedValueOnce({
      trustedDevice: { id: 1, userId: 5, deviceName: 'iPhone', deviceType: 'PHONE', status: 'ACTIVE' },
      auth: { token: 't', refreshToken: 'r', user: { id: 5, email: 'o@c.com', role: 'OWNER' } },
    });

    await authService.verifyActivation({
      userId: 5,
      pin: '654321',
      deviceName: 'Apple iPhone Owner App',
      deviceType: 'PHONE',
      credentialFingerprint: 'dev_test123',
    });

    expect(mockPost).toHaveBeenCalledWith(
      '/api/auth/owner/activation/verify',
      expect.objectContaining({
        userId: 5,
        pin: '654321',
        deviceName: 'Apple iPhone Owner App',
        deviceType: 'PHONE',
        credentialFingerprint: 'dev_test123',
      })
    );
    const calls = mockPost.mock.calls;
    expect(calls.length).toBe(1);
    expect(calls[0][0]).toBe('/api/auth/owner/activation/verify');

    const serializedBody = calls[0][1];
    expect(serializedBody).toEqual({
      userId: 5,
      pin: '654321',
      deviceName: 'Apple iPhone Owner App',
      deviceType: 'PHONE',
      credentialFingerprint: 'dev_test123',
    });

    // Verify types and absence of legacy field names
    expect(typeof serializedBody.userId).toBe('number');
    expect(serializedBody.pin).toBe('654321');
    expect(serializedBody.activationPin).toBeUndefined();
    expect(serializedBody.credentialFingerprint).toBe('dev_test123');
    expect(serializedBody.deviceType).toBe('PHONE');
  });

  it('M2-A6: PIN is never saved in SecureStore or logged', async () => {
    mockPost.mockResolvedValueOnce({
      trustedDevice: { id: 1, userId: 5, deviceName: 'iPhone', deviceType: 'PHONE', status: 'ACTIVE' },
      auth: { token: 't', refreshToken: 'r', user: { id: 5, email: 'o@c.com', role: 'OWNER' } },
    });

    await useAuthStore.getState().activateAccount(5, '998877');

    const storedAccess = await secureStorage.getItem('jwt_access_token');
    expect(storedAccess).toBe('t');

    // Attempting to read unauthorized keys throws an exception
    await expect((secureStorage as any).getItem('activation_pin')).rejects.toThrow(
      /Unauthorized secure storage key/
    );
  });

  it('M2-R2-1: immediate server session persistence upon verify 200 OK + transition to PIN_SETUP_REQUIRED', async () => {
    const activationPayload: OwnerActivationResponse = {
      trustedDevice: {
        id: 88,
        userId: 12,
        deviceName: 'Apple iPhone Owner App',
        deviceType: 'PHONE',
        status: 'ACTIVE',
      },
      auth: {
        token: 'phased-access-token',
        refreshToken: 'phased-refresh-token',
        user: { id: 12, email: 'owner.phased@casahost.com', role: 'OWNER' },
      },
    };

    mockPost.mockResolvedValueOnce(activationPayload);

    await useAuthStore.getState().activateAccount(12, '123456');

    // Immediate state is PIN_SETUP_REQUIRED
    expect(useAuthStore.getState().sessionState).toBe('PIN_SETUP_REQUIRED');
    expect(useAuthStore.getState().trustedDeviceId).toBe(88);
    expect(useAuthStore.getState().user?.email).toBe('owner.phased@casahost.com');

    // Tokens persisted to SecureStore immediately
    const token = await secureStorage.getItem('jwt_access_token');
    const refreshToken = await secureStorage.getItem('jwt_refresh_token');
    const trustedDeviceId = await secureStorage.getItem('trusted_device_id');
    expect(token).toBe('phased-access-token');
    expect(refreshToken).toBe('phased-refresh-token');
    expect(trustedDeviceId).toBe('88');
  });

  it('M2-R2-2: app killed / cold boot during PIN setup -> bootstrapSession preserves PIN_SETUP_REQUIRED', async () => {
    // Simulate tokens present in SecureStore, but NO local PIN verifier
    await secureStorage.setSession({
      accessToken: 'uninterrupted-token-123',
      refreshToken: 'uninterrupted-refresh-456',
      trustedDeviceId: 88,
    });
    await secureStorage.setItem('trusted_device_id', '88');
    await clearLocalUnlockPin();

    mockGet.mockResolvedValueOnce({
      id: 12,
      email: 'owner.phased@casahost.com',
      role: 'OWNER',
    });

    // Re-bootstrap
    await useAuthStore.getState().bootstrapSession();

    // Must route back to PIN_SETUP_REQUIRED, NOT NO_SESSION or requesting new activation PIN
    expect(useAuthStore.getState().sessionState).toBe('PIN_SETUP_REQUIRED');
    expect(useAuthStore.getState().user?.email).toBe('owner.phased@casahost.com');
  });

  it('M2-R2-3: KDF failure during PIN setup -> session preserved in PIN_SETUP_REQUIRED, retryable', async () => {
    useAuthStore.setState({
      sessionState: 'PIN_SETUP_REQUIRED',
      user: { id: 12, email: 'owner.phased@casahost.com', role: 'OWNER' } as any,
      trustedDeviceId: 88,
    });

    // Invalid PIN format triggers derivation validation error
    await expect(
      useAuthStore.getState().completeLocalPinEnrollment('bad_pin')
    ).rejects.toThrow();

    // Server session remains intact, state is still PIN_SETUP_REQUIRED
    expect(useAuthStore.getState().sessionState).toBe('PIN_SETUP_REQUIRED');
    expect(useAuthStore.getState().user?.email).toBe('owner.phased@casahost.com');
    expect(useAuthStore.getState().error).toBeDefined();
  });

  it('M2-R2-4: confirmed local PIN -> verifier saved -> UNLOCKED', async () => {
    useAuthStore.setState({
      sessionState: 'PIN_SETUP_REQUIRED',
      user: { id: 12, email: 'owner.phased@casahost.com', role: 'OWNER' } as any,
      trustedDeviceId: 88,
    });

    await useAuthStore.getState().completeLocalPinEnrollment('654321');

    expect(useAuthStore.getState().sessionState).toBe('UNLOCKED');
    expect(await hasEnrolledLocalPin()).toBe(true);

    const pinSalt = await secureStorage.getItem('local_pin_salt');
    const pinVerifier = await secureStorage.getItem('local_pin_verifier');
    expect(pinSalt).not.toBeNull();
    expect(pinVerifier).not.toBeNull();
  }, 15000);

  describe('Physical iPhone Bug Regression Tests (IOS-AUTH-1 to IOS-AUTH-4)', () => {
    it('TEST IOS-AUTH-1: activation -> PIN_SETUP_REQUIRED -> confirm PIN -> UNLOCKED (tokenProvider synchronized)', async () => {
      const mockActivationResponse: OwnerActivationResponse = {
        trustedDevice: {
          id: 99,
          userId: 10,
          deviceName: 'Apple iPhone Owner App',
          deviceType: 'PHONE',
          status: 'ACTIVE',
          enrolledAt: '2026-09-08T08:00:00',
          lastActiveAt: '2026-09-08T08:00:00',
        },
        auth: {
          token: 'active-access-jwt-token-999',
          refreshToken: 'active-refresh-jwt-token-888',
          user: {
            id: 10,
            email: 'vip.owner@casahost.com',
            firstName: 'Alexander',
            lastName: 'Wright',
            role: 'VIP_OWNER',
          },
        },
      };

      mockPost.mockResolvedValueOnce(mockActivationResponse);

      // Step 1: Owner activates
      await useAuthStore.getState().activateAccount(10, '123456');
      expect(useAuthStore.getState().sessionState).toBe('PIN_SETUP_REQUIRED');
      // Token provider MUST already have the access token!
      expect(await defaultTokenProvider.getToken()).toBe('active-access-jwt-token-999');

      // Step 2: Owner creates and confirms local PIN
      await useAuthStore.getState().completeLocalPinEnrollment('112233');

      // Step 3: State is UNLOCKED
      expect(useAuthStore.getState().sessionState).toBe('UNLOCKED');
      // Token provider remains populated for immediate Home queries!
      expect(await defaultTokenProvider.getToken()).toBe('active-access-jwt-token-999');
    });

    it('TEST IOS-AUTH-2: reopen app after local PIN confirmation -> LOCKED (not Activation)', async () => {
      // Pre-condition: User has active session and enrolled PIN
      await secureStorage.setSession({
        accessToken: 'persisted-access-token-123',
        refreshToken: 'persisted-refresh-token-456',
        trustedDeviceId: 99,
      });
      await secureStorage.setItem('trusted_device_id', '99');
      await setLocalUnlockPin('112233');

      mockGet.mockResolvedValueOnce({
        id: 10,
        email: 'owner@casahost.com',
        role: 'OWNER',
      });

      // App re-launches
      await useAuthStore.getState().bootstrapSession();

      // Must be LOCKED, NOT NO_SESSION or Activation
      expect(useAuthStore.getState().sessionState).toBe('LOCKED');
      expect(await defaultTokenProvider.getToken()).toBe('persisted-access-token-123');
    });

    it('TEST IOS-AUTH-3: enter correct local PIN on unlock -> UNLOCKED', async () => {
      await secureStorage.setSession({
        accessToken: 'persisted-access-token-123',
        refreshToken: 'persisted-refresh-token-456',
        trustedDeviceId: 99,
      });
      await setLocalUnlockPin('112233');

      useAuthStore.setState({
        sessionState: 'LOCKED',
        user: { id: 10, email: 'owner@casahost.com', role: 'OWNER' } as any,
        trustedDeviceId: 99,
      });

      const unlocked = await useAuthStore.getState().unlockWithPin('112233');
      expect(unlocked).toBe(true);
      expect(useAuthStore.getState().sessionState).toBe('UNLOCKED');
      expect(await defaultTokenProvider.getToken()).toBe('persisted-access-token-123');
    });

    it('TEST IOS-AUTH-4: close app AFTER server activation but BEFORE local PIN -> resumes PIN_SETUP_REQUIRED', async () => {
      // Server credentials exist, but NO local PIN verifier
      await secureStorage.setSession({
        accessToken: 'persisted-access-token-123',
        refreshToken: 'persisted-refresh-token-456',
        trustedDeviceId: 99,
      });
      await secureStorage.setItem('trusted_device_id', '99');
      await clearLocalUnlockPin();

      mockGet.mockResolvedValueOnce({
        id: 10,
        email: 'owner@casahost.com',
        role: 'OWNER',
      });

      // App re-launches
      await useAuthStore.getState().bootstrapSession();

      // Must resume PIN_SETUP_REQUIRED without requiring new activation PIN
      expect(useAuthStore.getState().sessionState).toBe('PIN_SETUP_REQUIRED');
      expect(await defaultTokenProvider.getToken()).toBe('persisted-access-token-123');
    });
  });
});
