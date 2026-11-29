import type { CasahostDesktopApi } from '../../shared/desktop-api';
import type {
  AdminLoginCredentials,
  AdminSession,
  AuthRepository,
} from '../repositories/interfaces';
import { RepositoryError } from '../repositories/interfaces';

export type AuthenticatedAdminSession = Omit<AdminSession, 'refreshCredential'>;

export type AdminLoginRequest = AdminLoginCredentials & {
  readonly rememberMe: boolean;
};

export type AuthServiceErrorCode =
  | 'INVALID_CREDENTIALS'
  | 'SECURE_STORAGE_UNAVAILABLE'
  | 'AUTHENTICATION_UNAVAILABLE';

export class AuthServiceError extends Error {
  constructor(
    readonly code: AuthServiceErrorCode,
    message: string,
    override readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'AuthServiceError';
  }
}

type SecureCredentialBridge = CasahostDesktopApi['auth'];

const publicSession = (session: AdminSession): AuthenticatedAdminSession => ({
  adminUser: session.adminUser,
  accessToken: session.accessToken,
  expiresAt: session.expiresAt,
});

/**
 * Owns authentication orchestration and keeps renderer pages independent from
 * repository details and desktop credential persistence.
 */
export class AuthService {
  private activeSession: AuthenticatedAdminSession | null = null;

  constructor(
    private readonly repository: AuthRepository,
    private readonly secureCredentials?: SecureCredentialBridge,
  ) {}

  async login(request: AdminLoginRequest): Promise<AuthenticatedAdminSession> {
    try {
      const session = await this.repository.login({
        identifier: request.identifier,
        password: request.password,
      });

      await this.persistRememberedCredential(session, request.rememberMe);
      this.activeSession = publicSession(session);
      return this.activeSession;
    } catch (error: unknown) {
      if (error instanceof AuthServiceError) throw error;
      if (error instanceof RepositoryError && error.code === 'UNAUTHORIZED') {
        throw new AuthServiceError(
          'INVALID_CREDENTIALS',
          'The email, username, or password is incorrect.',
          error,
        );
      }
      throw new AuthServiceError(
        'AUTHENTICATION_UNAVAILABLE',
        'Secure sign in is temporarily unavailable. Please try again.',
        error,
      );
    }
  }

  loginDemo(): Promise<AuthenticatedAdminSession> {
    return this.login({
      identifier: 'admin@casahost.local',
      password: 'password',
      rememberMe: false,
    });
  }

  getSession(): AuthenticatedAdminSession | null {
    return this.activeSession;
  }

  getCurrentAdmin() {
    return this.repository.getCurrentAdmin();
  }

  async logout(): Promise<void> {
    await this.repository.logout();
    this.activeSession = null;
    await this.secureCredentials?.clearSecureCredential();
  }

  private async persistRememberedCredential(
    session: AdminSession,
    rememberMe: boolean,
  ): Promise<void> {
    if (!this.secureCredentials) {
      if (rememberMe) {
        throw new AuthServiceError(
          'SECURE_STORAGE_UNAVAILABLE',
          'Secure credential storage is unavailable on this device.',
        );
      }
      return;
    }

    try {
      if (rememberMe && session.refreshCredential) {
        await this.secureCredentials.saveSecureCredential(session.refreshCredential);
      } else {
        await this.secureCredentials.clearSecureCredential();
      }
    } catch (error: unknown) {
      throw new AuthServiceError(
        'SECURE_STORAGE_UNAVAILABLE',
        'Your sign-in credential could not be stored securely.',
        error,
      );
    }
  }
}
