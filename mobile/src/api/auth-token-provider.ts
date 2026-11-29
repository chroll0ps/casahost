/**
 * CASAHOST Owner Mobile — In-Memory Auth Token Provider
 * 
 * Retains the current access token in-memory while the application is active.
 * Avoids reading hardware SecureStore on every single HTTP request.
 * 
 * Invariants:
 * 1. SecureStore -> Session Bootstrap -> InMemoryAuthTokenProvider -> Axios Header.
 * 2. Tokens are NEVER logged, printed, or placed in URL query parameters.
 * 3. Immediate in-memory invalidation upon 401 response.
 */

import { secureStorage } from '../storage/secure-storage';

export interface IAuthTokenProvider {
  getToken(): Promise<string | null>;
  /**
   * Returns the active in-memory token without touching SecureStore. HTTP
   * mutations use this fast path so a physical device command is not held up
   * by an asynchronous storage read after the session is already unlocked.
   */
  getCachedToken?(): string | null;
  setToken(token: string | null): void;
  clearToken(): void;
}

export class InMemoryAuthTokenProvider implements IAuthTokenProvider {
  private inMemoryToken: string | null = null;

  getCachedToken(): string | null {
    return this.inMemoryToken;
  }

  async getToken(): Promise<string | null> {
    if (this.inMemoryToken) {
      return this.inMemoryToken;
    }
    try {
      const stored = await secureStorage.getItem('jwt_access_token');
      if (stored) {
        this.inMemoryToken = stored;
        return stored;
      }
    } catch {
      // SecureStore read failure or unavailable
    }
    return null;
  }

  setToken(token: string | null): void {
    this.inMemoryToken = token;
  }

  clearToken(): void {
    this.inMemoryToken = null;
  }
}

export const defaultTokenProvider: IAuthTokenProvider = new InMemoryAuthTokenProvider();

