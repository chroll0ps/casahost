/**
 * CASAHOST Owner Mobile — Secure Storage Implementation
 * 
 * Backed by iOS Keychain and Android Keystore via expo-secure-store.
 * Stores authenticated session data in encrypted hardware-backed storage.
 * Strictly avoids AsyncStorage for security compliance.
 */

import * as SecureStore from 'expo-secure-store';
import { AllowedSecureKey, ISecureStorageService, SessionData } from './types';

const STORAGE_KEYS = {
  SESSION: 'casahost_secure_owner_session',
} as const;

const ALLOWED_SECURE_KEYS: ReadonlySet<string> = new Set<AllowedSecureKey>([
  'jwt_access_token',
  'jwt_refresh_token',
  'registered_device_id',
  'trusted_device_id',
  'local_pin_verifier',
  'local_pin_salt',
  'local_pin_device_secret',
  'biometrics_enabled',
  'remembered_owner_email',
]);

export class SecureStorageService implements ISecureStorageService {
  /**
   * Monotonic in-memory marker used by local-auth caches. It contains no
   * credential data; it only lets consumers invalidate a warmed cache after a
   * SecureStore write/delete without reading SecureStore on a hot path.
   */
  private storageRevision = 0;

  getRevision(): number {
    return this.storageRevision;
  }

  async isAvailable(): Promise<boolean> {
    try {
      return await SecureStore.isAvailableAsync();
    } catch {
      return false;
    }
  }

  async getSession(): Promise<SessionData | null> {
    const accessToken = await this.getItem('jwt_access_token');
    if (!accessToken) return null;
    const refreshToken = await this.getItem('jwt_refresh_token');
    const rawTrustedId = await this.getItem('trusted_device_id');
    return {
      accessToken,
      refreshToken: refreshToken ?? undefined,
      trustedDeviceId: rawTrustedId ? parseInt(rawTrustedId, 10) : undefined,
    };
  }

  async setSession(session: SessionData): Promise<void> {
    if (session.accessToken) {
      await this.setItem('jwt_access_token', session.accessToken);
    }
    if (session.refreshToken) {
      await this.setItem('jwt_refresh_token', session.refreshToken);
    }
    if (session.trustedDeviceId != null) {
      await this.setItem('trusted_device_id', String(session.trustedDeviceId));
    }
  }

  async clearSession(): Promise<void> {
    await this.deleteItem('jwt_access_token');
    await this.deleteItem('jwt_refresh_token');
    await this.deleteItem('trusted_device_id');
    try {
      await SecureStore.deleteItemAsync(STORAGE_KEYS.SESSION);
    } catch {
      // Ignored if key does not exist
    }
  }

  async getAccessToken(): Promise<string | null> {
    return await this.getItem('jwt_access_token');
  }

  async getItem(key: AllowedSecureKey): Promise<string | null> {
    this.assertKeyAllowed(key);
    try {
      return await SecureStore.getItemAsync(`casahost_sec_${key}`);
    } catch {
      return null;
    }
  }

  async setItem(key: AllowedSecureKey, value: string): Promise<void> {
    this.assertKeyAllowed(key);
    try {
      await SecureStore.setItemAsync(`casahost_sec_${key}`, value, {
        keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
      });
      this.storageRevision += 1;
    } catch {
      throw new Error(`Failed to persist ${key} to secure storage`);
    }
  }

  async deleteItem(key: AllowedSecureKey): Promise<void> {
    this.assertKeyAllowed(key);
    try {
      await SecureStore.deleteItemAsync(`casahost_sec_${key}`);
    } catch {
      // Ignored if key does not exist
    } finally {
      this.storageRevision += 1;
    }
  }

  private assertKeyAllowed(key: string): void {
    if (!ALLOWED_SECURE_KEYS.has(key)) {
      throw new Error(
        `[SECURITY] Unauthorized secure storage key: "${key}". Business caches (e.g. profile, activePropertyId) are forbidden in SecureStore.`
      );
    }
  }
}

export const secureStorage = new SecureStorageService();
