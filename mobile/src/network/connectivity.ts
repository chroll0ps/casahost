/**
 * CASAHOST Owner Mobile — Network & Connectivity Foundation
 * 
 * Provides connectivity status detection via NetInfo.
 * 
 * CRITICAL SAFETY INVARIANT:
 * Physical hardware commands (UNLOCK, LOCK, TURN_ON, TURN_OFF, Scene execution)
 * MUST NEVER be queued for automatic replay upon reconnection. Offline queued mutations
 * can cause physical hazards if executed unexpectedly when connectivity resumes.
 */

import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import { useEffect, useState } from 'react';

export type ConnectivityStatus = 'online' | 'offline' | 'unknown';

export interface ConnectivityService {
  checkConnectivity(): Promise<boolean>;
  /**
   * Returns the latest OS connectivity signal without performing any I/O.
   * Mutation hot paths use this snapshot to avoid awaiting NetInfo while an
   * already-online Owner is pressing a control. It is optional so lightweight
   * test adapters can continue to provide only checkConnectivity().
   */
  getKnownOnline?: () => boolean | null;
  subscribe(listener: (isOnline: boolean) => void): () => void;
}

// NetInfo.fetch() is useful at cold boot, but awaiting it before every
// deliberate mutation adds a visible preflight to an otherwise ready path.
// Keep the most recent OS signal so online commands can dispatch immediately;
// the HTTP request remains the authoritative connectivity check and still
// fails safely when the signal is stale.
let lastKnownOnline: boolean | null = null;

export const connectivityService: ConnectivityService = {
  getKnownOnline: () => lastKnownOnline,

  async checkConnectivity(): Promise<boolean> {
    if (lastKnownOnline !== null) return lastKnownOnline;
    try {
      const state = await NetInfo.fetch();
      lastKnownOnline = Boolean(state.isConnected && state.isInternetReachable !== false);
      return lastKnownOnline;
    } catch {
      lastKnownOnline = true;
      return true; // Fallback assume online to allow HTTP client to report real status
    }
  },

  subscribe(listener: (isOnline: boolean) => void): () => void {
    const unsubscribe = NetInfo.addEventListener((state: NetInfoState) => {
      const isOnline = Boolean(state.isConnected && state.isInternetReachable !== false);
      lastKnownOnline = isOnline;
      listener(isOnline);
    });
    return unsubscribe;
  },
};

/**
 * Guard an interactive mutation without adding a connectivity preflight to a
 * warmed online path. When the OS signal is already known, this returns
 * synchronously; only a cold/unknown signal performs the one-time NetInfo
 * read. The HTTP request remains the final connectivity authority.
 */
export function ensureOnlineForMutation(error: Error): void | Promise<void> {
  const known = connectivityService.getKnownOnline?.() ?? null;
  if (known === true) return;
  if (known === false) throw error;
  return connectivityService.checkConnectivity().then((online) => {
    if (!online) throw error;
  });
}

/**
 * Hook to monitor connectivity status reactively
 */
export function useConnectivity(): ConnectivityStatus {
  const [status, setStatus] = useState<ConnectivityStatus>('unknown');

  useEffect(() => {
    connectivityService.checkConnectivity().then((online) => {
      setStatus(online ? 'online' : 'offline');
    });

    const unsubscribe = connectivityService.subscribe((online) => {
      setStatus(online ? 'online' : 'offline');
    });

    return unsubscribe;
  }, []);

  return status;
}
