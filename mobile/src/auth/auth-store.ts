/**
 * CASAHOST Owner Mobile — Authentication & Session State Store
 * 
 * In-memory Zustand store managing session lifecycle, state machine transitions,
 * and hardware-backed credential synchronization.
 * 
 * STRICT ARCHITECTURE RULES:
 * 1. Tokens and device IDs are stored ONLY in SecureStore.
 * 2. In-memory profile data is NEVER persisted to AsyncStorage or SecureStore.
 * 3. 401 triggers single-refresh recovery or clean invalidation to NO_SESSION.
 */

import { create } from 'zustand';
import * as LocalAuthentication from 'expo-local-authentication';
import { secureStorage } from '../storage/secure-storage';
import { clearLocalUnlockPin, hasEnrolledLocalPin, setLocalUnlockPin, verifyLocalUnlockPin } from '../storage/local-pin';
import { setSessionExpiredHandler } from '../api/client';
import { defaultTokenProvider } from '../api/auth-token-provider';
import { clearAllServerCache } from '../state/query-client';
import { authService } from './auth-service';
import { APPROVAL_KEY_ALGORITHM, ensureApprovalPublicKey } from './device-approval-keys';
import { getDeviceEnrollmentMetadata, getOrCreateRegisteredDeviceId } from './registered-device';
import { ActivationVerifyRequest, ServerSessionValidationState, SessionState, UserProfile } from './types';
import { startDevTrace } from '../performance/dev-trace';
import { ENV } from '../config/env';

interface AuthStoreState {
  sessionState: SessionState;
  user: UserProfile | null;
  trustedDeviceId: number | null;
  registeredDeviceId: string | null;
  rememberedEmail: string | null;
  error: string | null;
  isBiometricsAvailable: boolean;
  /** Server reconciliation runs behind the local unlock gate. */
  serverSessionStatus: ServerSessionValidationState;

  // Actions
  bootstrapSession: () => Promise<void>;
  activateAccount: (userId: number, pin: string) => Promise<void>;
  completeLocalPinEnrollment: (appPin: string) => Promise<void>;
  loginWithPersonalPin: (email: string, pin: string) => Promise<void>;
  unlockWithPin: (pin: string) => Promise<boolean>;
  unlockWithBiometrics: () => Promise<boolean>;
  beginServerSessionValidation: () => Promise<ServerSessionValidationState>;
  lockSession: () => void;
  forgotLocalPin: () => Promise<void>;
  logout: () => Promise<void>;
  clearError: () => void;
}

// A keypad can deliver the sixth digit and a repeated tap in the same JS
// turn. Keep the unlock/recovery transition single-flight across renders.
let unlockAttemptInFlight = false;
let sessionValidationInFlight: Promise<ServerSessionValidationState> | null = null;
let sessionValidationGeneration = 0;
let authenticatedApiHostLogged = false;

function traceAuthenticatedApiHost(): void {
  if (!__DEV__ || authenticatedApiHostLogged) return;
  authenticatedApiHostLogged = true;
  try {
    console.log(`[CASAHOST perf] authenticated API host=${new URL(ENV.apiBaseUrl).host}`);
  } catch {
    console.log('[CASAHOST perf] authenticated API host=invalid');
  }
}

function getAuthFailureMessage(error: unknown, fallback: string): string {
  const candidate = error as { code?: unknown; message?: unknown } | null;
  if (candidate?.code === 'TIMEOUT' || candidate?.code === 'NETWORK_ERROR' || candidate?.code === 'SERVER_ERROR') {
    return typeof candidate.message === 'string' && candidate.message.length > 0
      ? candidate.message
      : 'Unable to reach CASAHOST. Check your connection and try again.';
  }
  if (candidate?.code === 'UNAUTHENTICATED') {
    return 'Incorrect PIN. Please try again.';
  }
  return fallback;
}

export const useAuthStore = create<AuthStoreState>((set, get) => ({
  sessionState: 'BOOTSTRAPPING',
  user: null,
  trustedDeviceId: null,
  registeredDeviceId: null,
  rememberedEmail: null,
  error: null,
  isBiometricsAvailable: false,
  serverSessionStatus: 'IDLE',

  bootstrapSession: async () => {
    try {
      if (__DEV__) {
        console.log('[M2-IOS] bootstrapSession starting');
      }
        sessionValidationGeneration += 1;
        set({ sessionState: 'BOOTSTRAPPING', error: null, serverSessionStatus: 'IDLE' });

      // Independent boot reads can run together. None of these reads depends
      // on the others, and serializing them made the first usable shell wait
      // on several SecureStore/native round trips before /me could start.
      const [regId, rememberedEmail, session, bioAvailable, hasPin] = await Promise.all([
        getOrCreateRegisteredDeviceId(),
        secureStorage.getItem('remembered_owner_email'),
        secureStorage.getSession(),
        (async () => {
          try {
            const [hasHw, isEnrolled] = await Promise.all([
              LocalAuthentication.hasHardwareAsync(),
              LocalAuthentication.isEnrolledAsync(),
            ]);
            return hasHw && isEnrolled;
          } catch {
            return false;
          }
        })(),
        hasEnrolledLocalPin(),
      ]);

      set({ registeredDeviceId: regId, isBiometricsAvailable: bioAvailable });
      if (rememberedEmail) set({ rememberedEmail });
      if (__DEV__) {
        console.log('[M2-IOS] registered_device_id present:', !!regId ? 'YES' : 'NO');
      }

      // Inspect existing SecureStore credentials. getSession already reads the
      // trusted-device binding, so avoid a second SecureStore lookup here.
      const trustedId = session?.trustedDeviceId ?? null;

      if (__DEV__) {
        console.log(
          '[M2-IOS] SecureStore credentials check -> token:',
          !!session?.accessToken ? 'YES' : 'NO',
          'refreshToken:',
          !!session?.refreshToken ? 'YES' : 'NO',
          'trustedDeviceId:',
          !!trustedId ? 'YES' : 'NO'
        );
      }

      if (!session || !session.accessToken) {
        if (__DEV__) {
          console.log('[M2-IOS] No stored session -> state:', hasPin ? 'LOGIN_REQUIRED' : 'NO_SESSION');
        }
        set({ sessionState: hasPin ? 'LOGIN_REQUIRED' : 'NO_SESSION', user: null, trustedDeviceId: null, serverSessionStatus: 'INVALID' });
        return;
      }

      set({ trustedDeviceId: trustedId });

      // CRITICAL: Synchronize token provider with stored access token before API requests
      defaultTokenProvider.setToken(session.accessToken);
      traceAuthenticatedApiHost();
      if (__DEV__) {
        console.log('[M2-IOS] tokenProvider synchronized with stored access token: YES');
      }

      // 4. Validate active session with backend
      try {
        if (__DEV__) {
          console.log('[M2-IOS] Validating active session via /api/auth/me');
        }
        const principal = await authService.validateCurrentPrincipal();
        if (__DEV__) {
          console.log('[M2-IOS] /api/auth/me -> 200, principal:', principal.role);
        }

        if (__DEV__) {
          console.log('[M2-IOS] local PIN enrolled:', hasPin ? 'YES' : 'NO');
          console.log('[M2-IOS] state ->', hasPin ? 'LOCKED' : 'PIN_SETUP_REQUIRED');
        }
        set({
          user: principal,
          sessionState: hasPin ? 'LOCKED' : 'PIN_SETUP_REQUIRED',
          serverSessionStatus: 'VALID',
        });

        // Approval-key enrollment is security-relevant but not required to
        // render the first authenticated screen. Keep it fail-closed and run
        // it after the shell can render so QR-only setup cannot add a startup
        // network waterfall. Missing/revoked keys still make approval fail
        // safely until this background reconciliation succeeds.
        if (trustedId) {
          setTimeout(() => {
            void (async () => {
              const stateAtDispatch = get().sessionState;
              if (stateAtDispatch !== 'LOCKED' && stateAtDispatch !== 'UNLOCKED' && stateAtDispatch !== 'PIN_SETUP_REQUIRED') return;
              try {
                const devices = await authService.listTrustedDevices();
                const currentDevice = devices.find((item) => item.id === trustedId);
                if (currentDevice && !currentDevice.approvalKeyId) {
                  const publicKey = await ensureApprovalPublicKey();
                  await authService.registerApprovalKey(trustedId, publicKey, APPROVAL_KEY_ALGORITHM);
                }
              } catch {
                // QR approval remains fail-closed when background enrollment
                // is unavailable; the next bootstrap/retry can reconcile it.
              }
            })();
          }, 0);
        }
        return;
      } catch {
        if (__DEV__) {
          console.log('[M2-IOS] /api/auth/me failed, attempting token refresh');
        }
        // Access token invalid or expired -> attempt ONE controlled refresh
        const refreshToken = session.refreshToken ?? (await secureStorage.getItem('jwt_refresh_token'));
        if (!refreshToken) {
          if (__DEV__) {
            console.log('[M2-IOS] No refresh token available -> clearing session to NO_SESSION');
          }
          await secureStorage.clearSession();
          defaultTokenProvider.clearToken();
          set({ sessionState: 'NO_SESSION', user: null, trustedDeviceId: null, serverSessionStatus: 'INVALID' });
          return;
        }

        try {
          set({ sessionState: 'REFRESHING' });
          if (__DEV__) {
            console.log('[M2-IOS] POST /api/auth/refresh-token starting');
          }
          const refreshed = await authService.refreshTokens(refreshToken);
          if (__DEV__) {
            console.log('[M2-IOS] POST /api/auth/refresh-token -> 200');
          }

          // Update SecureStore with reissued tokens
          await secureStorage.setItem('jwt_access_token', refreshed.token);
          if (refreshed.refreshToken) {
            await secureStorage.setItem('jwt_refresh_token', refreshed.refreshToken);
          }
          await secureStorage.setSession({
            accessToken: refreshed.token,
            refreshToken: refreshed.refreshToken ?? refreshToken,
            trustedDeviceId: trustedId ?? undefined,
          });

          // Synchronize token provider with refreshed token
          defaultTokenProvider.setToken(refreshed.token);
          traceAuthenticatedApiHost();
          if (__DEV__) {
            console.log('[M2-IOS] tokenProvider updated with refreshed token: YES');
          }

          if (__DEV__) {
            console.log('[M2-IOS] state ->', hasPin ? 'LOCKED' : 'PIN_SETUP_REQUIRED');
          }
          set({
            user: refreshed.user,
            sessionState: hasPin ? 'LOCKED' : 'PIN_SETUP_REQUIRED',
            serverSessionStatus: 'VALID',
          });
        } catch (refreshError: unknown) {
          if (__DEV__) {
            console.log('[M2-IOS] Refresh failed; clearing session credentials');
          }
          await secureStorage.clearSession();
          await secureStorage.deleteItem('jwt_access_token');
          await secureStorage.deleteItem('jwt_refresh_token');
          defaultTokenProvider.clearToken();
          const errorDetails = refreshError as { code?: string; errorCode?: string };
          const deviceRevoked = [errorDetails.code, errorDetails.errorCode]
            .filter(Boolean)
            .some((value) => value === 'DEVICE_REVOKED');
          const hasPin = await hasEnrolledLocalPin();
          set({
            sessionState: hasPin && !deviceRevoked ? 'LOGIN_REQUIRED' : 'NO_SESSION',
            user: null,
            trustedDeviceId: null,
            serverSessionStatus: 'INVALID',
          });
        }
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Session initialization failed';
      if (__DEV__) {
        console.log('[M2-IOS] bootstrapSession caught unhandled error:', message);
      }
      const hasPin = await hasEnrolledLocalPin();
      set({ sessionState: hasPin ? 'LOGIN_REQUIRED' : 'NO_SESSION', error: message, serverSessionStatus: 'UNAVAILABLE' });
    }
  },

  beginServerSessionValidation: () => {
    // Bootstrap may already have reconciled the stored token before the
    // unlock screen mounts. Preserve that authoritative result instead of
    // issuing a second /me request (which would put a valid PIN behind a
    // network round trip again).
    if (get().serverSessionStatus === 'VALID') {
      return Promise.resolve('VALID' as ServerSessionValidationState);
    }
    if (sessionValidationInFlight) return sessionValidationInFlight;

    const generation = ++sessionValidationGeneration;
    set({ serverSessionStatus: 'CHECKING' });

    let validation: Promise<ServerSessionValidationState>;
    validation = (async () => {
      // The access token is hydrated into the in-memory provider during
      // bootstrap. Reuse that hot-path value so a normal local unlock does
      // not wait on another SecureStore round-trip after the sixth digit.
      const cachedAccessToken = defaultTokenProvider.getCachedToken?.() ?? null;
      const session = cachedAccessToken
        ? { accessToken: cachedAccessToken }
        : await secureStorage.getSession();
      if (!session?.accessToken) {
        if (generation === sessionValidationGeneration) {
          set({ serverSessionStatus: 'INVALID' });
        }
        return 'INVALID';
      }

      defaultTokenProvider.setToken(session.accessToken);
      try {
        const principal = await authService.validateCurrentPrincipal({
          // This is a background probe while the local gate is visible. A
          // 401 must be consumed by this reconciliation, not navigate away
          // from the unlock screen or race the user's PIN entry.
          skipSessionExpiredHandler: true,
        });
        if (generation === sessionValidationGeneration) {
          set({ serverSessionStatus: 'VALID', user: principal });
        }
        return 'VALID';
      } catch (error: unknown) {
        const candidate = error as { statusCode?: number; code?: string; errorCode?: string } | null;
        const unauthenticated = candidate?.statusCode === 401 ||
          candidate?.code === 'UNAUTHENTICATED' || candidate?.errorCode === 'UNAUTHENTICATED';
        const result: ServerSessionValidationState = unauthenticated ? 'INVALID' : 'UNAVAILABLE';
        if (unauthenticated) {
          // Keep the unlock screen mounted, but never let a rejected bearer
          // token leak into the subsequent personal-PIN recovery request.
          // The global 401 navigation hook is intentionally bypassed for this
          // background probe; clearing the in-memory authority is still safe.
          defaultTokenProvider.clearToken();
        }
        if (generation === sessionValidationGeneration) {
          set({ serverSessionStatus: result });
        }
        return result;
      }
    })().finally(() => {
      if (sessionValidationInFlight === validation) {
        sessionValidationInFlight = null;
      }
    });

    sessionValidationInFlight = validation;
    return validation;
  },

  activateAccount: async (userId: number, pin: string) => {
    try {
      if (__DEV__) {
        console.log('[M2-IOS] activateAccount starting for userId:', userId);
      }
      set({ sessionState: 'ACTIVATING', error: null });

      const registeredDeviceId = await getOrCreateRegisteredDeviceId();
      const metadata = getDeviceEnrollmentMetadata();

      // The private key stays in the native keystore. If this device cannot
      // create a secure signing key, activation remains usable but QR approval
      // is safely unavailable until the device is enrolled again.
      let approvalPublicKey: string | undefined;
      try {
        approvalPublicKey = await ensureApprovalPublicKey();
      } catch {
        approvalPublicKey = undefined;
      }

      const request: ActivationVerifyRequest = {
        userId,
        pin,
        deviceName: metadata.deviceName,
        deviceType: metadata.deviceType,
        credentialFingerprint: registeredDeviceId,
        ...(approvalPublicKey ? { approvalPublicKey, approvalKeyAlgorithm: APPROVAL_KEY_ALGORITHM } : {}),
      };

      if (__DEV__) {
        console.log('[M2-IOS] POST /api/auth/owner/activation/verify sending request');
      }
      const response = await authService.verifyActivation(request);
      if (__DEV__) {
        console.log(
          '[M2-IOS] activation response received: trustedDevice:',
          !!response.trustedDevice?.id ? 'YES' : 'NO'
        );
      }

      // Extract backend trustedDevice.id and auth tokens
      const trustedDeviceId = response.trustedDevice.id;
      const { token, refreshToken, user } = response.auth;

      // CRITICAL CRASH SAFETY (M2-R2 Item 1 / M2-R3 Item 1):
      // IMMEDIATELY persist backend credentials before local PIN setup.
      // Activation PIN is single-use and already consumed by the backend.
      // Persist ONLY allowed credential keys to SecureStore (no profile cache).
      await secureStorage.setItem('jwt_access_token', token);
      if (__DEV__) console.log('[M2-IOS] access token stored: YES');
      await secureStorage.setItem('jwt_refresh_token', refreshToken);
      if (__DEV__) console.log('[M2-IOS] refresh token stored: YES');
      await secureStorage.setItem('trusted_device_id', String(trustedDeviceId));
      if (__DEV__) console.log('[M2-IOS] trustedDeviceId stored: YES');
      await secureStorage.setSession({
        accessToken: token,
        refreshToken,
        trustedDeviceId,
      });
      if (user?.email) {
        await secureStorage.setItem('remembered_owner_email', user.email.trim().toLowerCase());
      }

      // CRITICAL TOKEN PROVIDER SYNCHRONIZATION:
      // Synchronize in-memory token provider immediately so that subsequent
      // authenticated queries send Bearer token.
      defaultTokenProvider.setToken(token);
      traceAuthenticatedApiHost();
      if (__DEV__) console.log('[M2-IOS] tokenProvider token updated: YES');

      // Transition to PIN_SETUP_REQUIRED; user profile held exclusively in memory
      if (__DEV__) console.log('[M2-IOS] state -> PIN_SETUP_REQUIRED');
      set({
        sessionState: 'PIN_SETUP_REQUIRED',
        user,
        trustedDeviceId,
        registeredDeviceId,
        rememberedEmail: user?.email?.trim().toLowerCase() ?? get().rememberedEmail,
        serverSessionStatus: 'VALID',
        error: null,
      });
    } catch (err: unknown) {
      if (__DEV__) {
        const msg = err instanceof Error ? err.message : 'Unknown activation error';
        console.log('[M2-IOS] activation failed:', msg, '-> state: NO_SESSION');
      }
      set({ sessionState: 'NO_SESSION' });
      throw err;
    }
  },

  completeLocalPinEnrollment: async (appPin: string) => {
    try {
      if (__DEV__) {
        console.log('[M2-IOS] completeLocalPinEnrollment starting');
      }
      if (!/^\d{6}$/.test(appPin)) {
        throw new Error('Local PIN must be exactly 6 digits');
      }
      // Persist the server credential before the local unlock verifier.  If
      // the app is interrupted, the next boot can safely retry setup while
      // the activation session remains valid.
      await authService.setMobileLoginPin(appPin);
      await setLocalUnlockPin(appPin);
      if (__DEV__) {
        console.log('[M2-IOS] local PIN verifier stored: YES');
        console.log('[M2-IOS] state -> UNLOCKED');
      }
      set({ sessionState: 'UNLOCKED', error: null });
    } catch (err: unknown) {
      // PIN SETUP COMMIT FAILURE (M2-R2 Item 3):
      // Do NOT delete the valid server session.
      // Remain PIN_SETUP_REQUIRED and allow retry.
      const message = err instanceof Error ? err.message : 'Failed to derive or store local PIN';
      if (__DEV__) {
        console.log('[M2-IOS] completeLocalPinEnrollment error:', message, '-> remaining in PIN_SETUP_REQUIRED');
      }
      set({ sessionState: 'PIN_SETUP_REQUIRED', error: message });
      throw err;
    }
  },

  loginWithPersonalPin: async (email: string, pin: string) => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      set({ error: 'Please enter your email address.' });
      throw new Error('Email is required');
    }
    if (!/^\d{6}$/.test(pin)) {
      set({ error: 'Please enter your 6-digit PIN.' });
      throw new Error('PIN must be exactly 6 digits');
    }

    // Keep the normal login surface mounted while the credential request is
    // in flight. ACTIVATING is reserved for first-device enrollment; reusing
    // it here would make RootNavigator swap to the activation screen during
    // an ordinary sign-in.
    set({ sessionState: 'LOGIN_REQUIRED', error: null });
    try {
      const registeredDeviceId = await getOrCreateRegisteredDeviceId();
      const response = await authService.loginWithPersonalPin(normalizedEmail, pin, registeredDeviceId);
      await secureStorage.setItem('jwt_access_token', response.token);
      await secureStorage.setItem('jwt_refresh_token', response.refreshToken);
      const trustedDeviceId = response.trustedDeviceId ?? null;
      await secureStorage.setItem('remembered_owner_email', normalizedEmail);
      if (trustedDeviceId != null) {
        await secureStorage.setItem('trusted_device_id', String(trustedDeviceId));
      }
      await secureStorage.setSession({
        accessToken: response.token,
        refreshToken: response.refreshToken,
        trustedDeviceId: trustedDeviceId ?? undefined,
      });
      defaultTokenProvider.setToken(response.token);
      traceAuthenticatedApiHost();
      set({
        sessionState: 'UNLOCKED',
        user: response.user,
        registeredDeviceId,
        trustedDeviceId,
        rememberedEmail: normalizedEmail,
        serverSessionStatus: 'VALID',
        error: null,
      });
    } catch (err: unknown) {
      defaultTokenProvider.clearToken();
      set({ sessionState: 'LOGIN_REQUIRED', error: err instanceof Error ? err.message : 'Couldn’t sign in. Please try again.' });
      throw err;
    }
  },

  unlockWithPin: async (pin: string) => {
    if (unlockAttemptInFlight) return false;
    unlockAttemptInFlight = true;
    const trace = startDevTrace('unlock.pin');
    trace.mark('sixth-digit');
    set({ sessionState: 'UNLOCKING', error: null });
    try {
      // Keep the personal PIN a string all the way through local and server
      // verification. In particular, values such as 012345 must not lose
      // their leading zero.
      if (!/^\d{6}$/.test(pin)) {
        set({ sessionState: 'LOCKED', error: 'Incorrect PIN. Please try again.' });
        trace.finish('failure');
        return false;
      }
      const hasPin = await hasEnrolledLocalPin();
      if (!hasPin) {
        set({ sessionState: 'LOCKED', error: 'Please activate this device before signing in.' });
        trace.finish('failure');
        return false;
      }

      trace.mark('local-verifier-start');
      const valid = await verifyLocalUnlockPin(pin);
      trace.mark('local-verifier-result');
      if (!valid) {
        if (__DEV__) console.log('[M2-IOS] unlockWithPin: incorrect PIN');
        set({ sessionState: 'LOCKED', error: 'Incorrect PIN. Please try again.' });
        trace.finish('failure');
        return false;
      }

      // The access token is hydrated into the in-memory provider during
      // bootstrap. Reuse that hot-path value so a normal local unlock does
      // not wait on another SecureStore round-trip after the sixth digit.
      const cachedAccessToken = defaultTokenProvider.getCachedToken?.() ?? null;
      const session = cachedAccessToken
        ? { accessToken: cachedAccessToken }
        : await secureStorage.getSession();
      // The unlock screen starts this probe as soon as it mounts. If the PIN
      // arrives first, await the same single-flight promise instead of doing a
      // second /me request on the critical tap path.
      if (session?.accessToken) {
        defaultTokenProvider.setToken(session.accessToken);
        const currentValidation = get().serverSessionStatus;
        // A transiently unavailable probe must not put a locally valid PIN
        // back behind another network round trip. Keep the existing
        // offline-tolerant gate and let the next authenticated request
        // reconcile the session normally.
        const validation = currentValidation === 'VALID' || currentValidation === 'UNAVAILABLE'
          ? currentValidation
          : await get().beginServerSessionValidation();
        trace.mark('server-session-state');
        if (validation === 'VALID') {
          const principal = get().user;
          if (principal) {
            set({ user: principal, sessionState: 'UNLOCKED', error: null });
          } else {
            // A valid probe always supplies a principal, but preserve the
            // session if an older build returned only a success marker.
            set({ sessionState: 'UNLOCKED', error: null });
          }
          if (__DEV__) console.log('[M8-R5E.4] unlockWithPin: active session already validated -> state: UNLOCKED');
          trace.mark('navigation-unlocked');
          trace.finish('success');
          return true;
        }
        if (validation === 'UNAVAILABLE') {
          // Keep the accepted offline-tolerant local gate behavior for a
          // transient network failure. The next authenticated request will
          // reconcile the session normally.
          set({ sessionState: 'UNLOCKED', error: null });
          trace.mark('navigation-unlocked');
          trace.finish('unavailable');
          return true;
        }
        if (__DEV__) console.log('[M8-R5E.4] unlockWithPin: server session invalid -> starting recovery');
        // The local credential is valid, but the server session is not.
        // Fall through to the accepted personal-PIN recovery flow below.
      }

      const rememberedEmail = get().rememberedEmail ?? await secureStorage.getItem('remembered_owner_email');
      // A local unlock can be exercised against an already-hydrated in-memory
      // profile (for example while the session bootstrap is still reconciling).
      // Never invent a server login without a persisted remembered identity.
      if (!session?.accessToken && get().user && !rememberedEmail) {
        set({ sessionState: 'UNLOCKED', error: null });
        trace.mark('navigation-unlocked');
        trace.finish('success');
        return true;
      }
      const registeredDeviceId = await getOrCreateRegisteredDeviceId();
      if (!rememberedEmail || !registeredDeviceId) {
        set({ sessionState: 'LOCKED', error: 'Incorrect PIN. Please try again.' });
        trace.finish('failure');
        return false;
      }

      // Recover the remote session without entering Activation or mounting
      // the normal Login screen mid-flight. Credentials are persisted before
      // the atomic state transition to the authenticated shell.
      const recovered = await authService.loginWithPersonalPin(rememberedEmail, pin, registeredDeviceId);
      await secureStorage.setItem('jwt_access_token', recovered.token);
      await secureStorage.setItem('jwt_refresh_token', recovered.refreshToken);
      if (recovered.trustedDeviceId != null) {
        await secureStorage.setItem('trusted_device_id', String(recovered.trustedDeviceId));
      }
      await secureStorage.setSession({
        accessToken: recovered.token,
        refreshToken: recovered.refreshToken,
        trustedDeviceId: recovered.trustedDeviceId,
      });
      defaultTokenProvider.setToken(recovered.token);
      traceAuthenticatedApiHost();
      set({
        sessionState: 'UNLOCKED',
        user: recovered.user,
        registeredDeviceId,
        trustedDeviceId: recovered.trustedDeviceId ?? get().trustedDeviceId,
        rememberedEmail: rememberedEmail.trim().toLowerCase(),
        serverSessionStatus: 'VALID',
        error: null,
      });
      if (__DEV__) console.log('[M2-IOS] unlockWithPin: server session recovered -> state: UNLOCKED');
      trace.mark('navigation-unlocked');
      trace.finish('success');
      return true;
    } catch (error: unknown) {
      defaultTokenProvider.clearToken();
      set({
        sessionState: 'LOCKED',
        error: getAuthFailureMessage(error, 'Unable to sign in. Please try again.'),
      });
      if (__DEV__) {
        const message = error instanceof Error ? error.message : 'Unlock failed';
        console.log('[M2-IOS] unlockWithPin failed:', message);
      }
      trace.finish('failure');
      return false;
    } finally {
      unlockAttemptInFlight = false;
    }
  },

  unlockWithBiometrics: async () => {
    try {
      set({ error: null });
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Unlock CASAHOST Owner Account',
        cancelLabel: 'Use PIN',
        fallbackLabel: 'Use PIN',
        disableDeviceFallback: false,
      });

      if (result.success) {
        // Biometrics is also a local gate. Prefer the already-hydrated token
        // and only touch SecureStore during a cold/unhydrated recovery path.
        const cachedAccessToken = defaultTokenProvider.getCachedToken?.() ?? null;
        const session = cachedAccessToken
          ? { accessToken: cachedAccessToken }
          : await secureStorage.getSession();
        if (session?.accessToken) {
          defaultTokenProvider.setToken(session.accessToken);
          const currentValidation = get().serverSessionStatus;
          const validation = currentValidation === 'VALID' || currentValidation === 'UNAVAILABLE'
            ? currentValidation
            : await get().beginServerSessionValidation();
          if (validation === 'VALID' || validation === 'UNAVAILABLE') {
            // Biometric unlock is a local gate. A valid preflight session is
            // used immediately; a transient transport failure preserves the
            // existing session for normal request reconciliation.
            set({ sessionState: 'UNLOCKED', error: null });
            if (__DEV__) {
              console.log('[M8-R5E.4] unlockWithBiometrics: session gate accepted -> state: UNLOCKED');
            }
            return true;
          }
          set({
            sessionState: 'LOCKED',
            error: 'Your session has expired. Enter your PIN to sign in again.',
          });
          defaultTokenProvider.clearToken();
          return false;
        }
        if (__DEV__) {
          console.log('[M2-IOS] unlockWithBiometrics: success -> state: UNLOCKED');
        }
        if (session?.accessToken || get().user) {
          set({ sessionState: 'UNLOCKED', error: null });
        } else {
          set({ sessionState: 'LOCKED', error: 'Your session is not available. Enter your PIN to sign in again.' });
          return false;
        }
        return true;
      }
      return false;
    } catch {
      return false;
    }
  },

  lockSession: () => {
    if (get().sessionState === 'UNLOCKED') {
      if (__DEV__) {
        console.log('[M2-IOS] lockSession -> state: LOCKED');
      }
      set({ sessionState: 'LOCKED', error: null });
    }
  },

  forgotLocalPin: async () => {
    if (__DEV__) {
      console.log('[M2-IOS] forgotLocalPin triggered -> clearing local PIN, tokens, and cache');
    }
    sessionValidationGeneration += 1;
    sessionValidationInFlight = null;
    defaultTokenProvider.clearToken();
    await clearLocalUnlockPin();
    await secureStorage.clearSession();
    await secureStorage.deleteItem('jwt_access_token');
    await secureStorage.deleteItem('jwt_refresh_token');
    await secureStorage.deleteItem('trusted_device_id');
    await secureStorage.deleteItem('remembered_owner_email');
    clearAllServerCache();
    const hasPin = await hasEnrolledLocalPin();
    if (__DEV__) console.log('[M2-IOS] state ->', hasPin ? 'LOGIN_REQUIRED' : 'NO_SESSION');
    set({
      sessionState: hasPin ? 'LOGIN_REQUIRED' : 'NO_SESSION',
      user: null,
      trustedDeviceId: null,
      rememberedEmail: null,
      serverSessionStatus: 'INVALID',
      error: null,
    });
  },

  logout: async () => {
    if (__DEV__) {
      console.log('[M2-IOS] logout triggered -> clearing tokens and cache');
    }
    sessionValidationGeneration += 1;
    sessionValidationInFlight = null;
    set({ sessionState: 'LOGGING_OUT', serverSessionStatus: 'INVALID' });
    // Best-effort server revocation. Local credentials are always cleared even
    // if the network is unavailable, but a live session is explicitly closed
    // whenever the server can be reached.
    try {
      await authService.logout();
    } catch {
      // Continue local logout; the server will reject the session once it
      // expires or is revoked from the Security Sessions surface.
    }
    defaultTokenProvider.clearToken();
    await secureStorage.clearSession();
    await secureStorage.deleteItem('jwt_access_token');
    await secureStorage.deleteItem('jwt_refresh_token');
    clearAllServerCache();
    // Keep the locally enrolled personal PIN so an existing installation can
    // sign in again through the normal login screen. Activation is a one-time
    // bootstrap flow and must not be shown after a deliberate logout.
    const hasPin = await hasEnrolledLocalPin();
    if (__DEV__) {
      console.log('[M2-IOS] state ->', hasPin ? 'LOGIN_REQUIRED' : 'NO_SESSION');
    }
    set({
      sessionState: hasPin ? 'LOGIN_REQUIRED' : 'NO_SESSION',
      user: null,
      trustedDeviceId: null,
      rememberedEmail: get().rememberedEmail,
      serverSessionStatus: 'INVALID',
      error: null,
    });
  },

  clearError: () => set({ error: null }),
}));

// Register global 401 session expiration hook with ApiClient
setSessionExpiredHandler(() => {
  const store = useAuthStore.getState();
  if (__DEV__) {
    console.log('[M2-IOS] sessionExpiredHandler triggered, current state:', store.sessionState);
  }
  // Session expiration is valid ONLY when currently authenticated (UNLOCKED or LOCKED).
  // Must NOT destroy in-flight activation or PIN setup state.
  if (store.sessionState === 'UNLOCKED' || store.sessionState === 'LOCKED') {
    if (__DEV__) {
      console.log('[M2-IOS] state -> SESSION_EXPIRED');
    }
    useAuthStore.setState({
      sessionState: 'SESSION_EXPIRED',
      error: 'Your session has expired. Please log in again.',
    });
  } else if (__DEV__) {
    console.log('[M2-IOS] sessionExpiredHandler ignored for state:', store.sessionState);
  }
});
