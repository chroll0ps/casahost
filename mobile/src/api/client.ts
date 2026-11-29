/**
 * CASAHOST Owner Mobile — Centralized Typed HTTP Client
 * 
 * Configured Axios instance with automatic Bearer token injection,
 * unique request correlation IDs, timeout controls, and centralized error normalization.
 * Strictly avoids logging raw tokens or confidential payload parameters.
 */

import axios, {
  AxiosInstance,
  AxiosRequestConfig,
  AxiosResponse,
  InternalAxiosRequestConfig,
} from 'axios';
import { ENV } from '../config/env';
import { defaultTokenProvider, IAuthTokenProvider } from './auth-token-provider';
import { normalizeError } from './errors';
import { startDevTrace } from '../performance/dev-trace';
import type { DevTrace } from '../performance/dev-trace';

/** Request options used for background session probes.
 *
 * A probe that runs while the local unlock gate is displayed must not turn a
 * transient/expired response into a second navigation event.  The normal
 * authenticated request path keeps the existing 401 invalidation behavior;
 * callers may opt out only for this explicit, read-only reconciliation.
 */
export type ApiRequestConfig = AxiosRequestConfig & {
  skipSessionExpiredHandler?: boolean;
  /** Optional parent trace for a latency-sensitive command dispatch. */
  devTrace?: DevTrace;
};

export type SessionExpiredHandler = () => void;
let globalSessionExpiredHandler: SessionExpiredHandler | null = null;

function safeTraceRoute(url: string | undefined): string {
  const path = (url ?? 'unknown').split('?')[0];
  // Keep endpoint shape useful while redacting numeric and opaque identifiers
  // (challenge IDs, device IDs, and similar values) from development logs.
  return path.replace(/\/(?:[0-9]+|[A-Za-z0-9_-]{12,})(?=\/|$)/g, '/:id');
}

export const setSessionExpiredHandler = (handler: SessionExpiredHandler | null): void => {
  globalSessionExpiredHandler = handler;
};

export class ApiClient {
  private instance: AxiosInstance;
  private tokenProvider: IAuthTokenProvider;

  constructor(
    baseUrl: string = ENV.apiBaseUrl,
    tokenProvider: IAuthTokenProvider = defaultTokenProvider
  ) {
    this.tokenProvider = tokenProvider;
    // eslint-disable-next-line import/no-named-as-default-member
    this.instance = axios.create({
      baseURL: baseUrl,
      timeout: ENV.apiTimeoutMs,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
    });

    // eslint-disable-next-line import/no-named-as-default-member
    const nativeAdapter = axios.getAdapter(this.instance.defaults.adapter);
    this.instance.defaults.adapter = (config) => {
      const trace = (config as InternalAxiosRequestConfig & { __casahostTrace?: DevTrace }).__casahostTrace;
      trace?.mark('C5-post-started');
      trace?.mark('HTTP_REQUEST_NATIVE_DISPATCH');
      trace?.mark('M7-native-http-dispatch');
      return nativeAdapter(config);
    };

    this.setupInterceptors();
  }

  private setupInterceptors(): void {
    // Request Interceptor: Attach Bearer Token & Correlation ID. This handler
    // intentionally returns a config synchronously when the authenticated
    // token is already warm in memory. An `async` interceptor would insert a
    // Promise hop before every physical command even though no I/O is needed.
    this.instance.interceptors.request.use(
      (config: InternalAxiosRequestConfig) => {
        const cachedToken = this.tokenProvider.getCachedToken?.() ?? null;
        if (cachedToken) return this.decorateRequest(config, cachedToken);

        // Cold boot is the only path that may hydrate SecureStore. Once the
        // session store has warmed the provider, the hot path above is fully
        // synchronous and the native adapter can begin immediately.
        return this.tokenProvider.getToken().then(
          (token) => this.decorateRequest(config, token),
          (error) => Promise.reject(normalizeError(error))
        );
      },
      (error) => Promise.reject(normalizeError(error))
    );

    // Response Interceptor: Normalize Errors & Handle 401 Session Invalidation
    this.instance.interceptors.response.use(
      (response: AxiosResponse) => {
        const trace = (response.config as InternalAxiosRequestConfig & { __casahostTrace?: DevTrace }).__casahostTrace;
        trace?.mark(`response-${response.status}`);
        if (!(response.config as ApiRequestConfig).devTrace) trace?.finish('success');
        return response;
      },
      (error) => {
        const normalized = normalizeError(error);
        const url = error.config?.url || '';

        const trace = (error.config as InternalAxiosRequestConfig & { __casahostTrace?: DevTrace } | undefined)?.__casahostTrace;
        trace?.mark(`response-${normalized.statusCode || 'error'}`);
        if (!(error.config as ApiRequestConfig | undefined)?.devTrace) trace?.finish('failure');

        const isUnauthenticatedAuthEndpoint =
          url.includes('/activation/verify') ||
          url.includes('/activation/provision') ||
          url.includes('/owner/login') ||
          url.includes('/refresh-token');

        const skipSessionExpiredHandler = Boolean(
          (error.config as (AxiosRequestConfig & { skipSessionExpiredHandler?: boolean }) | undefined)
            ?.skipSessionExpiredHandler
        );

        if (normalized.statusCode === 401 && !isUnauthenticatedAuthEndpoint && !skipSessionExpiredHandler) {
          if (__DEV__) {
            console.log(
              `[M2-IOS] 401 on authenticated endpoint ${url} -> clearing token and notifying sessionExpiredHandler`
            );
          }
          this.tokenProvider.clearToken();
          if (globalSessionExpiredHandler) {
            globalSessionExpiredHandler();
          }
        }
        return Promise.reject(normalized);
      }
    );
  }

  private decorateRequest(config: InternalAxiosRequestConfig, token: string | null): InternalAxiosRequestConfig {
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    // Keep one lightweight timing path for mobile network diagnostics. It
    // records no token/body and marks the closest JS boundary to Axios' native
    // adapter dispatch. A command can pass its parent trace so the complete
    // timeline remains correlated with the tap.
    const commandTrace = (config as ApiRequestConfig).devTrace;
    if (__DEV__) {
      const trace = commandTrace ?? startDevTrace(`http.${config.method?.toUpperCase() ?? 'REQUEST'} ${safeTraceRoute(config.url)}`);
      if (commandTrace) trace.mark('C4-auth-interceptor-complete');
      trace.mark(commandTrace ? 'M6-interceptors-complete' : 'dispatch');
      (config as InternalAxiosRequestConfig & { __casahostTrace?: DevTrace }).__casahostTrace = trace;
    }

    // Attach lightweight correlation ID for backend audit logging.
    if (config.headers && !config.headers['X-Correlation-Id']) {
      const randomId = Math.random().toString(36).substring(2, 10);
      // Keep the command's dev trace joinable with Spring's request log
      // without putting credentials or payload content into the header.
      config.headers['X-Correlation-Id'] = commandTrace?.correlationId ?? `mob-${Date.now()}-${randomId}`;
    }

    return config;
  }

  async get<T>(url: string, config?: ApiRequestConfig): Promise<T> {
    const response = await this.instance.get<T>(url, config);
    return response.data;
  }

  async post<T>(url: string, data?: unknown, config?: ApiRequestConfig): Promise<T> {
    const response = await this.instance.post<T>(url, data, config);
    return response.data;
  }

  async put<T>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
    const response = await this.instance.put<T>(url, data, config);
    return response.data;
  }

  async patch<T>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
    const response = await this.instance.patch<T>(url, data, config);
    return response.data;
  }

  async delete<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
    const response = await this.instance.delete<T>(url, config);
    return response.data;
  }

  // Escape hatch for direct AxiosInstance access in advanced tests
  getRawInstance(): AxiosInstance {
    return this.instance;
  }
}

export const apiClient = new ApiClient();
