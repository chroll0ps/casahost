import { ApiError } from '@/lib/api/client';

export type AuthBootstrapState = 'LOADING' | 'AUTHENTICATED' | 'UNAUTHENTICATED' | 'ERROR';

export interface AuthBootstrapSnapshot {
  mounted: boolean;
  pending: boolean;
  user: unknown;
  error: unknown;
}

export function isUnauthorizedAuthError(error: unknown): boolean {
  if (error instanceof ApiError) return error.status === 401;
  return Boolean(error && typeof error === 'object' && 'status' in error && (error as { status?: unknown }).status === 401);
}

/**
 * Resolve the owner-shell gate into an exhaustive terminal state. In
 * particular, an error is never treated as missing data (which would keep a
 * `!user` loader mounted forever).
 */
export function resolveAuthBootstrapState({ mounted, pending, user, error }: AuthBootstrapSnapshot): AuthBootstrapState {
  if (!mounted || (pending && !user)) return 'LOADING';
  if (isUnauthorizedAuthError(error)) return 'UNAUTHENTICATED';
  if (error) return 'ERROR';
  if (user) return 'AUTHENTICATED';
  return 'ERROR';
}
