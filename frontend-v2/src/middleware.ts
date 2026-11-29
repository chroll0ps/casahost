import { NextRequest, NextResponse } from 'next/server';
import {
  OWNER_AUTHENTICATED_LANDING,
  OWNER_LAST_AUTH_ROUTE_COOKIE,
  safeOwnerReturnPath,
} from './lib/auth/route-guard';

const OWNER_SESSION_COOKIE = 'casahost_owner_session';

/**
 * Prevent a hard `/login` document request from ever composing the public
 * shell for an already-authenticated Owner. The session cookie is forwarded
 * to Spring and only a successful `/api/auth/me` response authorizes the
 * early redirect; cookie presence alone is never trusted.
 */
export async function middleware(request: NextRequest) {
  const sessionCookie = request.cookies.get(OWNER_SESSION_COOKIE)?.value;
  if (!sessionCookie) return NextResponse.next();

  const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL)?.replace(/\/$/, '');
  if (!apiBase) return NextResponse.next();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5_000);
  try {
    const response = await fetch(`${apiBase}/api/auth/me`, {
      method: 'GET',
      headers: { Accept: 'application/json', Cookie: `${OWNER_SESSION_COOKIE}=${sessionCookie}` },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) return NextResponse.next();

    const remembered = safeOwnerReturnPath(request.cookies.get(OWNER_LAST_AUTH_ROUTE_COOKIE)?.value);
    const target = new URL(remembered ?? OWNER_AUTHENTICATED_LANDING, request.url);
    return NextResponse.redirect(target);
  } catch {
    // If Spring is unavailable, leave the request for the normal client
    // bootstrap so unauthenticated Owners can still sign in and no fake
    // authenticated state is created.
    return NextResponse.next();
  } finally {
    clearTimeout(timeout);
  }
}

export const config = {
  matcher: ['/login', '/login/:path*'],
};
