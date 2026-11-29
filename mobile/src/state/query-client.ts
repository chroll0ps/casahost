/**
 * CASAHOST Owner Mobile — TanStack Query Configuration
 * 
 * Provides production-grade query defaults with in-memory caching.
 * Explicitly avoids automatic persistence of sensitive data (Guest passes,
 * credentials, access tokens) to disk storage.
 */

import { QueryClient, focusManager } from '@tanstack/react-query';
import { AppState, AppStateStatus, Platform } from 'react-native';

let isFocusManagerConfigured = false;

/**
 * Connects React Native AppState to TanStack Query focusManager exactly once.
 * Revalidates active on-screen queries when app transitions from background to active.
 */
export function setupQueryFocusManager(): () => void {
  if (isFocusManagerConfigured) {
    return () => {};
  }
  isFocusManagerConfigured = true;

  focusManager.setEventListener((handleFocus) => {
    const subscription = AppState.addEventListener('change', (status: AppStateStatus) => {
      if (Platform.OS !== 'web') {
        handleFocus(status === 'active');
      }
    });

    return () => {
      subscription.remove();
    };
  });

  return () => {
    isFocusManagerConfigured = false;
  };
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Realtime events invalidate active resources immediately.  A short
      // fresh window keeps tab revisits instant and prevents a focus/refetch
      // waterfall while still revalidating promptly when data is stale.
      staleTime: 10_000,
      gcTime: 5 * 60_000, // 5 minutes in-memory retention
      retry: 2, // Safe retry strategy for idempotent GET requests
      refetchOnWindowFocus: true, // Revalidates active queries when app/screen returns to foreground
      refetchOnReconnect: true, // Queries safely refetch when mobile reconnects
      networkMode: 'online', // Queries may pause and refetch on reconnect
    },
    mutations: {
      networkMode: 'always', // CRITICAL: Mutations execute immediately and NEVER pause for auto-replay
      retry: 0, // CRITICAL: Zero automatic retry on physical/business mutations
      gcTime: 0, // CRITICAL: Mutations are not retained in persistent cache
      // CRITICAL SAFETY ARCHITECTURE:
      // Replay prevention is enforced by:
      // 1. No mutation persister (zero AsyncStorage/SecureStore mutation queue).
      // 2. networkMode: 'always' (prevents pausing/deferral of offline mutations).
      // 3. Pre-dispatch connectivity check with immediate OfflineCommandRejectedError.
      // 4. retry: 0 (zero automatic retries on physical/business commands).
      // gcTime: 0 ensures instantaneous in-memory mutation garbage collection.
    },
  },
});

/**
 * Clears in-memory server cache when user logs out.
 */
export function clearAllServerCache(): void {
  queryClient.clear();
}

