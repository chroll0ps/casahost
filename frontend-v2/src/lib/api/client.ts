export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL)?.replace(/\/$/, '') ?? '';

/**
 * Authentication bootstrap must always settle. A browser fetch otherwise has
 * no deadline, so a temporarily unreachable Spring instance can leave every
 * protected route behind its startup fallback indefinitely.
 */
export const AUTH_BOOTSTRAP_TIMEOUT_MS = 10_000;

/** Owner-safe categories used to present Assistant failures without leaking
 * provider, transport, or backend implementation details. */
export type AssistantErrorCategory =
  | 'ASSISTANT_TEMPORARILY_UNAVAILABLE'
  | 'ASSISTANT_TIMEOUT'
  | 'ASSISTANT_INVALID_RESPONSE'
  | 'ASSISTANT_CONTEXT_EXPIRED'
  | 'ASSISTANT_AUTH_REQUIRED'
  | 'ASSISTANT_FORBIDDEN'
  | 'ASSISTANT_VALIDATION_ERROR'
  | 'ASSISTANT_INTERNAL_ERROR';

const TEMPORARY_ASSISTANT_CODES = new Set([
  'LLM_RATE_LIMITED',
  'CIRCUIT_OPEN',
  'LLM_PROVIDER_ERROR',
  'LLM_PROVIDER_UNAVAILABLE',
  'ASSISTANT_PROVIDER_UNAVAILABLE',
  'ASSISTANT_SERVICE_UNAVAILABLE',
]);

const INVALID_ASSISTANT_CODES = new Set([
  'LLM_INVALID_RESPONSE',
  'PROVIDER_RESPONSE_INVALID',
  'ASSISTANT_INVALID_RESPONSE',
]);

/**
 * Classify only the bounded, product-facing Assistant error contract.  The
 * HTTP status and safe backend code are hints; Spring remains authoritative
 * for authorization and execution decisions.
 */
export function classifyAssistantError(status?: number, code?: string): AssistantErrorCategory {
  const normalizedCode = code?.toUpperCase();
  if (normalizedCode === 'ASSISTANT_CONTEXT_EXPIRED' || normalizedCode === 'CONTEXT_EXPIRED') return 'ASSISTANT_CONTEXT_EXPIRED';
  if (normalizedCode === 'LLM_TIMEOUT' || normalizedCode === 'ASSISTANT_TIMEOUT' || status === 408) return 'ASSISTANT_TIMEOUT';
  if (INVALID_ASSISTANT_CODES.has(normalizedCode ?? '')) return 'ASSISTANT_INVALID_RESPONSE';
  if (normalizedCode === 'VALIDATION_ERROR' || status === 400 || status === 422) return 'ASSISTANT_VALIDATION_ERROR';
  if (status === 401) return 'ASSISTANT_AUTH_REQUIRED';
  if (status === 403) return 'ASSISTANT_FORBIDDEN';
  if (TEMPORARY_ASSISTANT_CODES.has(normalizedCode ?? '') || status === 429 || status === 502 || status === 503 || status === 504 || status === 0) {
    return 'ASSISTANT_TEMPORARILY_UNAVAILABLE';
  }
  return 'ASSISTANT_INTERNAL_ERROR';
}

export class ApiError extends Error {
  readonly status: number;
  readonly details: unknown;
  readonly code?: string;

  constructor(message: string, status: number, details?: unknown, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
    this.code = code;
  }
}

export function apiUrl(path: string): string {
  if (!API_BASE_URL) {
    throw new ApiError('Owner Web API URL is not configured.', 0);
  }
  // Keep loopback development sessions on one canonical host. Opening the
  // portal at 127.0.0.1 while the configured API uses localhost (or the
  // reverse) makes a host-only WebSession cookie look missing on follow-up
  // requests in some browsers. This is an alias correction, not a fallback:
  // production/staging hosts and the configured port remain untouched.
  let baseUrl = API_BASE_URL;
  if (typeof window !== 'undefined') {
    try {
      const configured = new URL(API_BASE_URL);
      const pageHost = window.location.hostname;
      const loopbackHosts = new Set(['localhost', '127.0.0.1']);
      if (loopbackHosts.has(configured.hostname) && loopbackHosts.has(pageHost)) {
        configured.hostname = pageHost;
        baseUrl = configured.toString().replace(/\/$/, '');
      }
    } catch {
      // Preserve the configured URL; apiFetch will surface malformed setup
      // through its existing typed configuration error path.
    }
  }
  return `${baseUrl}${path}`;
}

function readCookie(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const prefix = `${encodeURIComponent(name)}=`;
  const value = document.cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix));
  return value ? decodeURIComponent(value.slice(prefix.length)) : undefined;
}

let csrfBootstrap: Promise<void> | null = null;

async function ensureCsrfCookie(): Promise<string | undefined> {
  if (typeof window === 'undefined') return undefined;
  const existing = readCookie('XSRF-TOKEN');
  if (existing) return existing;

  // Resolve Spring's deferred CSRF token once for concurrent browser
  // mutations. This is a GET bootstrap only; it never retries a mutation.
  csrfBootstrap ??= fetch(apiUrl('/api/auth/csrf'), {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  }).then(() => undefined).catch(() => undefined).finally(() => {
    csrfBootstrap = null;
  });
  await csrfBootstrap;
  return readCookie('XSRF-TOKEN');
}

async function readResponseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  // JSON mutation bodies must advertise their media type explicitly. Without
  // this header browser fetch sends text/plain, which Spring cannot bind to
  // OwnerChallengeInitRequest and surfaces only as a generic 500 response.
  if (init.body != null && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const isMutation = (init.method ?? 'GET').toUpperCase() !== 'GET';
  // Spring's cookie-authenticated mutations require the double-submit CSRF
  // proof. Explicit Authorization headers remain supported for non-browser
  // callers, but the Owner web client never sources one from browser storage.
  if (isMutation && !headers.has('Authorization') && !headers.has('X-XSRF-TOKEN')) {
    const csrfToken = await ensureCsrfCookie();
    if (csrfToken) headers.set('X-XSRF-TOKEN', csrfToken);
  }

  const isAuthBootstrapRequest = path === '/api/auth/me';
  const authController = isAuthBootstrapRequest && !init.signal && typeof AbortController !== 'undefined'
    ? new AbortController()
    : undefined;
  const authTimeout = authController
    ? setTimeout(() => authController.abort(), AUTH_BOOTSTRAP_TIMEOUT_MS)
    : undefined;
  const requestSignal = authController?.signal ?? init.signal;

  try {
    const response = await fetch(apiUrl(path), {
      ...init,
      headers,
      credentials: 'include',
      cache: 'no-store',
      ...(requestSignal ? { signal: requestSignal } : {}),
    });
    const body = await readResponseBody(response);

    if (!response.ok) {
      const bodyData = body && typeof body === 'object' && body !== null && 'data' in body
        ? (body as { data?: unknown }).data
        : body;
      const code = bodyData && typeof bodyData === 'object' && 'code' in bodyData && typeof (bodyData as { code?: unknown }).code === 'string'
        ? (bodyData as { code: string }).code
        : typeof body === 'object' && body !== null && 'code' in body && typeof (body as { code?: unknown }).code === 'string'
          ? (body as { code: string }).code
          : undefined;
      const message = bodyData && typeof bodyData === 'object' && 'message' in bodyData
        ? String((bodyData as { message?: unknown }).message)
        : typeof body === 'object' && body !== null && 'message' in body
          ? String((body as { message?: unknown }).message)
        : `Backend request failed (${response.status}).`;
      if (typeof window !== 'undefined' && isMutation) {
        const assistant = path.includes('/assistant');
        window.dispatchEvent(new CustomEvent('casahost-api-error', {
          detail: {
            message,
            status: response.status,
            code,
            ...(assistant ? { assistant, category: classifyAssistantError(response.status, code) } : {}),
          },
        }));
      }
      throw new ApiError(message, response.status, body, code);
    }

    return body as T;
  } catch (error) {
    if (authController?.signal.aborted && !(error instanceof ApiError)) {
      throw new ApiError('Unable to reach CASAHOST right now.', 0, error);
    }
    if (typeof window !== 'undefined' && isMutation && (!(error instanceof ApiError) || error.status === 0)) {
      const message = error instanceof Error ? error.message : 'The request could not be completed. Please try again.';
      window.dispatchEvent(new CustomEvent('casahost-api-error', {
        detail: {
          message,
          ...(path.includes('/assistant') ? { assistant: true, category: classifyAssistantError(error instanceof ApiError ? error.status : 0, error instanceof ApiError ? error.code : undefined) } : {}),
        },
      }));
      // Keep transport failures on the same typed path as HTTP failures so
      // command hooks do not emit a duplicate local notification.
      if (!(error instanceof ApiError)) throw new ApiError(message, 0, error);
    }
    throw error;
  } finally {
    if (authTimeout) clearTimeout(authTimeout);
  }
}

export function extractApiData<T>(body: unknown): T {
  if (body && typeof body === 'object' && 'data' in body) {
    return (body as { data: T }).data;
  }
  return body as T;
}

export function extractApiArray<T>(body: unknown): T[] {
  const data = extractApiData<unknown>(body);
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === 'object' && 'content' in data && Array.isArray((data as { content?: unknown }).content)) {
    return (data as { content: T[] }).content;
  }
  throw new ApiError('Backend returned an invalid collection.', 200, body);
}

/** Remove credentials written by pre-convergence Owner Web builds. */
export function clearLegacyAuthStorage(): void {
  if (typeof window === 'undefined') return;
  for (const key of [
    'casahost-token',
    'casahost-user',
    'casahost-auth-storage',
  ]) {
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
  }
}

/** Clear browser auth/UI state on an intentional logout. */
export function clearOwnerSessionStorage(): void {
  if (typeof window === 'undefined') return;
  clearLegacyAuthStorage();
  localStorage.removeItem('casahost-owner-ui-state');
  sessionStorage.removeItem('casahost-owner-ui-state');
  localStorage.removeItem('casahost-selected-property-id');
  sessionStorage.removeItem('casahost-selected-property-id');
  localStorage.removeItem('casahost_gate_valid');
  sessionStorage.removeItem('casahost_gate_valid');
  sessionStorage.removeItem('casahost-owner-last-auth-route');
  document.cookie = 'casahost-owner-last-auth-route=; Path=/; Max-Age=0; SameSite=Lax';
}
