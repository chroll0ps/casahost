/**
 * CASAHOST Owner Mobile — Secure Storage Types
 * 
 * Hardware-backed secure storage is strictly reserved for credentials
 * and session security materials.
 * 
 * Business caches (profile, properties, devices) and UI state (selectedPropertyId)
 * are STRICTLY FORBIDDEN from secure storage.
 */

export type AllowedSecureKey =
  | 'jwt_access_token'
  | 'jwt_refresh_token'
  | 'registered_device_id'
  | 'trusted_device_id'
  | 'local_pin_verifier'
  | 'local_pin_salt'
  | 'local_pin_device_secret'
  | 'biometrics_enabled'
  | 'remembered_owner_email';

export interface SessionData {
  accessToken: string;
  refreshToken?: string;
  trustedDeviceId?: number;
}

export interface ISecureStorageService {
  getSession(): Promise<SessionData | null>;
  setSession(session: SessionData): Promise<void>;
  clearSession(): Promise<void>;
  getAccessToken(): Promise<string | null>;
  getItem(key: AllowedSecureKey): Promise<string | null>;
  setItem(key: AllowedSecureKey, value: string): Promise<void>;
  deleteItem(key: AllowedSecureKey): Promise<void>;
  isAvailable(): Promise<boolean>;
}
