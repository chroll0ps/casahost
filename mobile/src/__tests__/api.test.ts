import { normalizeError } from '../api/errors';
import { ApiClient } from '../api/client';
import { IAuthTokenProvider, InMemoryAuthTokenProvider } from '../api/auth-token-provider';
import { secureStorage } from '../storage/secure-storage';

describe('API Foundation', () => {
  describe('normalizeError', () => {
    it('normalizes 401 Unauthorized', () => {
      const axiosError = {
        isAxiosError: true,
        response: { status: 401, data: {} },
      };
      const normalized = normalizeError(axiosError);
      expect(normalized.code).toBe('UNAUTHENTICATED');
      expect(normalized.statusCode).toBe(401);
    });

    it('keeps Owner Mobile login rejection distinct from a session timeout', () => {
      const axiosError = {
        isAxiosError: true,
        config: { url: '/api/auth/owner/login' },
        response: { status: 401, data: {} },
      };

      const normalized = normalizeError(axiosError);

      expect(normalized.code).toBe('UNAUTHENTICATED');
      expect(normalized.message).toBe('Invalid email or PIN. Please try again.');
    });

    it('normalizes 403 Forbidden', () => {
      const axiosError = {
        isAxiosError: true,
        response: { status: 403, data: {} },
      };
      const normalized = normalizeError(axiosError);
      expect(normalized.code).toBe('FORBIDDEN');
      expect(normalized.statusCode).toBe(403);
    });

    it('normalizes 404 Not Found', () => {
      const axiosError = {
        isAxiosError: true,
        response: { status: 404, data: {} },
      };
      const normalized = normalizeError(axiosError);
      expect(normalized.code).toBe('NOT_FOUND');
      expect(normalized.statusCode).toBe(404);
    });

    it('normalizes 409 Conflict', () => {
      const axiosError = {
        isAxiosError: true,
        response: { status: 409, data: { message: 'Command in progress' } },
      };
      const normalized = normalizeError(axiosError);
      expect(normalized.code).toBe('CONFLICT');
      expect(normalized.message).toBe('Command in progress');
    });

    it('normalizes 422 Validation Error', () => {
      const axiosError = {
        isAxiosError: true,
        response: { status: 422, data: { message: 'Invalid temperature' } },
      };
      const normalized = normalizeError(axiosError);
      expect(normalized.code).toBe('VALIDATION_ERROR');
      expect(normalized.message).toBe('Invalid temperature');
    });

    it('normalizes 429 Rate Limited', () => {
      const axiosError = {
        isAxiosError: true,
        response: { status: 429, data: {} },
      };
      const normalized = normalizeError(axiosError);
      expect(normalized.code).toBe('RATE_LIMITED');
      expect(normalized.statusCode).toBe(429);
    });

    it('normalizes 500 Server Error', () => {
      const axiosError = {
        isAxiosError: true,
        response: { status: 500, data: {} },
      };
      const normalized = normalizeError(axiosError);
      expect(normalized.code).toBe('SERVER_ERROR');
      expect(normalized.statusCode).toBe(500);
    });

    it('normalizes network disconnect', () => {
      const networkError = {
        isAxiosError: true,
        code: 'ERR_NETWORK',
      };
      const normalized = normalizeError(networkError);
      expect(normalized.code).toBe('NETWORK_ERROR');
    });

    it('normalizes timeout failure', () => {
      const timeoutError = {
        isAxiosError: true,
        code: 'ECONNABORTED',
        message: 'timeout of 15000ms exceeded',
      };
      const normalized = normalizeError(timeoutError);
      expect(normalized.code).toBe('TIMEOUT');
    });
  });

  describe('ApiClient Auth Injection', () => {
    it('injects Bearer token into requests when available without logging token', async () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      const mockTokenProvider: IAuthTokenProvider = {
        getToken: jest.fn().mockResolvedValue('test-access-token-abc'),
        setToken: jest.fn(),
        clearToken: jest.fn(),
      };

      const client = new ApiClient('http://localhost:8085', mockTokenProvider);
      const rawAxios = client.getRawInstance();

      // Test request interceptor directly
      const requestInterceptor = (rawAxios.interceptors.request as any).handlers[0].fulfilled;
      const initialConfig = { headers: {} as any };
      const modifiedConfig = await requestInterceptor(initialConfig);

      expect(modifiedConfig.headers.Authorization).toBe('Bearer test-access-token-abc');
      expect(modifiedConfig.headers['X-Correlation-Id']).toBeDefined();
      expect(mockTokenProvider.getToken).toHaveBeenCalledTimes(1);

      // Verify token is never logged
      const loggedOutput = consoleSpy.mock.calls.flat().join(' ');
      expect(loggedOutput).not.toContain('test-access-token-abc');
      consoleSpy.mockRestore();
    });

    it('uses the active in-memory token without awaiting secure storage', async () => {
      const getToken = jest.fn().mockResolvedValue('storage-token-should-not-be-read');
      const mockTokenProvider: IAuthTokenProvider = {
        getCachedToken: jest.fn().mockReturnValue('active-session-token'),
        getToken,
        setToken: jest.fn(),
        clearToken: jest.fn(),
      };

      const client = new ApiClient('http://localhost:8085', mockTokenProvider);
      const rawAxios = client.getRawInstance();
      const requestInterceptor = (rawAxios.interceptors.request as any).handlers[0].fulfilled;
      const interceptorResult = requestInterceptor({ headers: {} as any });
      // A warmed authenticated request must not cross an async interceptor
      // boundary before Axios can hand it to the native adapter.
      expect(interceptorResult).not.toBeInstanceOf(Promise);
      const modifiedConfig = await interceptorResult;

      expect(modifiedConfig.headers.Authorization).toBe('Bearer active-session-token');
      expect(getToken).not.toHaveBeenCalled();
    });

    it('does not inject Authorization header when token is null', async () => {
      const mockTokenProvider: IAuthTokenProvider = {
        getToken: jest.fn().mockResolvedValue(null),
        setToken: jest.fn(),
        clearToken: jest.fn(),
      };

      const client = new ApiClient('http://localhost:8085', mockTokenProvider);
      const rawAxios = client.getRawInstance();

      const requestInterceptor = (rawAxios.interceptors.request as any).handlers[0].fulfilled;
      const initialConfig = { headers: {} as any };
      const modifiedConfig = await requestInterceptor(initialConfig);

      expect(modifiedConfig.headers.Authorization).toBeUndefined();
    });

    it('clears token and invokes session-expired callback on 401 error for authenticated endpoints', async () => {
      const mockTokenProvider: IAuthTokenProvider = {
        getToken: jest.fn().mockResolvedValue('expired-token'),
        setToken: jest.fn(),
        clearToken: jest.fn(),
      };

      const client = new ApiClient('http://localhost:8085', mockTokenProvider);
      const rawAxios = client.getRawInstance();

      const responseErrorInterceptor = (rawAxios.interceptors.response as any).handlers[0].rejected;
      const mockAxiosError = {
        isAxiosError: true,
        config: { url: '/api/owner/properties', method: 'get' },
        response: { status: 401, data: { message: 'Unauthorized' } },
      };

      await expect(responseErrorInterceptor(mockAxiosError)).rejects.toThrow();
      expect(mockTokenProvider.clearToken).toHaveBeenCalledTimes(1);
    });

    it('does NOT invoke session-expired callback on 401 for unauthenticated activation endpoints', async () => {
      const mockTokenProvider: IAuthTokenProvider = {
        getToken: jest.fn().mockResolvedValue(null),
        setToken: jest.fn(),
        clearToken: jest.fn(),
      };

      const client = new ApiClient('http://localhost:8085', mockTokenProvider);
      const rawAxios = client.getRawInstance();

      const responseErrorInterceptor = (rawAxios.interceptors.response as any).handlers[0].rejected;
      const mockAxiosError = {
        isAxiosError: true,
        config: { url: '/api/auth/owner/activation/verify', method: 'post' },
        response: { status: 401, data: { message: 'Invalid PIN' } },
      };

      await expect(responseErrorInterceptor(mockAxiosError)).rejects.toThrow();
      expect(mockTokenProvider.clearToken).not.toHaveBeenCalled();
    });
  });

  describe('InMemoryAuthTokenProvider SecureStore Fallback', () => {
    it('lazily retrieves token from SecureStore if in-memory cache is empty', async () => {
      await secureStorage.setItem('jwt_access_token', 'fallback-stored-token-123');

      const provider = new InMemoryAuthTokenProvider();
      const token = await provider.getToken();
      expect(token).toBe('fallback-stored-token-123');

      // Subsequent calls return cached token
      provider.setToken('manually-set-token');
      expect(await provider.getToken()).toBe('manually-set-token');

      provider.clearToken();
      // After clear, falls back again if still in SecureStore
      expect(await provider.getToken()).toBe('fallback-stored-token-123');

      await secureStorage.deleteItem('jwt_access_token');
      provider.clearToken();
      expect(await provider.getToken()).toBeNull();
    });
  });
});
