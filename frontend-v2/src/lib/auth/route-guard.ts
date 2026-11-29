/** Shared Owner Web route policy. Authentication authority stays server-side
 * (`/api/auth/me`); these helpers only classify safe navigation targets. */

export const OWNER_AUTHENTICATED_LANDING = '/dashboard';
export const OWNER_LAST_AUTH_ROUTE_STORAGE_KEY = 'casahost-owner-last-auth-route';
/** Navigation-only companion for hard document requests. It is never used as
 * authentication authority; `/api/auth/me` remains the source of truth. */
export const OWNER_LAST_AUTH_ROUTE_COOKIE = 'casahost-owner-last-auth-route';

const protectedPrefixes = [
  '/dashboard',
  '/devices',
  '/rooms',
  '/automations',
  '/schedules',
  '/scenes',
  '/profile',
  '/security',
  '/activity',
  '/properties',
  '/access-history',
  '/access-passes',
  '/guests',
] as const;

export function isProtectedOwnerPath(pathname: string): boolean {
  if (!pathname || !pathname.startsWith('/') || pathname.startsWith('//')) return false;
  return protectedPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/** Accept only an internal absolute Owner path; never pass an external URL to
 * router.replace/push. Query strings and hashes are retained intentionally. */
export function safeOwnerReturnPath(value: string | null | undefined): string | null {
  if (!value) return null;
  let candidate = value;
  try {
    candidate = decodeURIComponent(value);
  } catch {
    return null;
  }
  if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.includes('\\')) return null;
  const pathname = candidate.split(/[?#]/, 1)[0] ?? '';
  return isProtectedOwnerPath(pathname) ? candidate : null;
}

/** Navigation context only; `/api/auth/me` remains the authentication authority. */
export function rememberLastOwnerRoute(pathname: string, search = '', hash = ''): void {
  if (typeof window === 'undefined') return;
  const candidate = safeOwnerReturnPath(`${pathname}${search}${hash}`);
  if (!candidate) return;
  try {
    window.sessionStorage.setItem(OWNER_LAST_AUTH_ROUTE_STORAGE_KEY, candidate);
    // A short-lived, same-site copy lets the server-side `/login` boundary
    // restore the last safe page on a hard navigation without rendering the
    // public login shell first. This cookie contains navigation context only.
    document.cookie = `${OWNER_LAST_AUTH_ROUTE_COOKIE}=${encodeURIComponent(candidate)}; Path=/; Max-Age=3600; SameSite=Lax`;
  } catch {
    // Restricted/private browser storage is optional; callers retain a safe
    // dashboard fallback when it is unavailable.
  }
}

export function readLastOwnerRoute(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = safeOwnerReturnPath(window.sessionStorage.getItem(OWNER_LAST_AUTH_ROUTE_STORAGE_KEY));
    if (stored) return stored;
    const cookie = document.cookie
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${OWNER_LAST_AUTH_ROUTE_COOKIE}=`));
    return safeOwnerReturnPath(cookie?.slice(OWNER_LAST_AUTH_ROUTE_COOKIE.length + 1));
  } catch {
    return null;
  }
}
