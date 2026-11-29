/**
 * CASAHOST Owner Mobile — Main Application Entrypoint
 * 
 * Configures:
 * 1. SafeAreaProvider for notch and system insets
 * 2. QueryClientProvider with TanStack Query production defaults
 * 3. RootNavigator with typed navigation graph
 * 
 * Realtime is started only after the authenticated Owner shell is unlocked;
 * the stream is never opened from individual screens.
 */

import React, { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import { RootNavigator } from './src/navigation/RootNavigator';
import { queryClient, setupQueryFocusManager } from './src/state/query-client';
import { CommandFeedbackProvider } from './src/components/feedback/CommandFeedbackContext';
import { CasaCommandIsland } from './src/components/feedback/CasaCommandIsland';
import { ScheduleNotificationBridge } from './src/components/notifications/ScheduleNotificationBridge';
import { useAuthStore } from './src/auth/auth-store';
import { configureOwnerRealtime, ownerRealtime } from './src/realtime/owner-realtime';

const OwnerRealtimeBridge: React.FC = () => {
  const sessionState = useAuthStore((state) => state.sessionState);

  useEffect(() => {
    const authenticated = sessionState === 'UNLOCKED';
    if (authenticated) {
      void ownerRealtime.start();
    } else {
      ownerRealtime.stop();
    }
    return () => {
      if (authenticated) ownerRealtime.stop();
    };
  }, [sessionState]);

  return null;
};

export default function App() {
  useEffect(() => {
    const teardown = setupQueryFocusManager();
    return () => {
      teardown();
    };
  }, []);

  configureOwnerRealtime(queryClient);

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <CommandFeedbackProvider>
          <OwnerRealtimeBridge />
          <ScheduleNotificationBridge />
          <RootNavigator />
          <CasaCommandIsland />
          <StatusBar style="dark" />
        </CommandFeedbackProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
