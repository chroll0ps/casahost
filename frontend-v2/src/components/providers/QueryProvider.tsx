'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { useEffect, useRef } from 'react';
import { useAuthStore } from '@/lib/stores/useAuthStore';
import { useCurrentUser } from '@/hooks/useAuth';

function AuthBootstrap() {
  const { data: user, error, status, fetchStatus } = useCurrentUser();
  const syncFromServer = useAuthStore((state) => state.syncFromServer);
  const previousTrace = useRef<string | null>(null);

  useEffect(() => {
    if (process.env.NODE_ENV !== 'development') return;
    console.info('[AUTH_BOOTSTRAP]', {
      event: 'MOUNT',
      pathname: typeof window === 'undefined' ? undefined : window.location.pathname,
      timestamp: new Date().toISOString(),
    });
    return () => {
      console.info('[AUTH_BOOTSTRAP]', {
        event: 'UNMOUNT',
        pathname: typeof window === 'undefined' ? undefined : window.location.pathname,
        timestamp: new Date().toISOString(),
      });
    };
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV !== 'development') return;
    const errorStatus = error && typeof error === 'object' && 'status' in error
      ? (error as { status?: unknown }).status
      : undefined;
    const traceKey = `${status}:${fetchStatus}:${Boolean(user)}:${String(errorStatus ?? '')}`;
    if (previousTrace.current === traceKey) return;
    previousTrace.current = traceKey;
    const event = status === 'pending'
      ? 'QUERY_START'
      : status === 'success'
        ? 'QUERY_SUCCESS'
        : errorStatus === 401
          ? 'QUERY_401'
          : 'QUERY_ERROR';
    console.info('[AUTH_BOOTSTRAP]', {
      event,
      pathname: typeof window === 'undefined' ? undefined : window.location.pathname,
      queryStatus: status,
      fetchStatus,
      hasCurrentUser: Boolean(user),
      error: errorStatus,
      timestamp: new Date().toISOString(),
    });
  }, [error, fetchStatus, status, user]);

  // Keep one server-authoritative identity in memory for the whole app. Route
  // layouts consume the same query rather than independently bootstrapping
  // `/api/auth/me` on every navigation.
  useEffect(() => {
    if (user) syncFromServer({ ...user, id: String(user.id) });
  }, [syncFromServer, user]);

  return null;
}

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60 * 1000,
        refetchOnWindowFocus: false,
      },
    },
  }));
  const sessionKey = useAuthStore((state) => `${state.isAuthenticated ? 'authenticated' : 'anonymous'}:${state.user?.id ?? ''}`);
  const previousSessionKey = useRef(sessionKey);

  useEffect(() => {
    if (previousSessionKey.current !== sessionKey) {
      const wasAuthenticated = previousSessionKey.current.startsWith('authenticated:');
      const isAuthenticated = sessionKey.startsWith('authenticated:');
      // Preserve the in-flight currentUser bootstrap when it promotes the
      // principal from anonymous to authenticated. Clear only on logout or a
      // switch between two authenticated owners.
      if (wasAuthenticated && (!isAuthenticated || previousSessionKey.current !== sessionKey)) {
        queryClient.clear();
      }
      previousSessionKey.current = sessionKey;
    }
  }, [queryClient, sessionKey]);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthBootstrap />
      {children}
    </QueryClientProvider>
  );
}
