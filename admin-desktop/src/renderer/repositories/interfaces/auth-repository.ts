import type { AdminUser } from '../../types/domain';

export type AdminLoginCredentials = {
  readonly identifier: string;
  readonly password: string;
};

export type AdminSession = {
  readonly adminUser: AdminUser;
  readonly accessToken: string;
  readonly expiresAt: string;
  /** Opaque rotation credential; only the AuthService may pass this to secure desktop storage. */
  readonly refreshCredential?: string;
};

export interface AuthRepository {
  login(credentials: AdminLoginCredentials): Promise<AdminSession>;
  getCurrentAdmin(): Promise<AdminUser | null>;
  logout(): Promise<void>;
}
