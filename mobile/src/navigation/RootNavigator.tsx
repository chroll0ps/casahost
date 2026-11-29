/**
 * CASAHOST Owner Mobile — Root Stack Navigator
 * 
 * Orchestrates session lifecycle, authentication guards, local unlock gate,
 * and authenticated app shell navigation.
 */

import React, { useEffect, useRef } from 'react';
import { AppState, View, StyleSheet, ActivityIndicator } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { NavigationContainer } from '@react-navigation/native';
import { BottomTabNavigator } from './BottomTabNavigator';
import { DevelopmentShowcaseScreen } from './DevelopmentShowcaseScreen';
import { ActivationScreen } from '../screens/auth/ActivationScreen';
import { LoginScreen } from '../screens/auth/LoginScreen';
import { LocalUnlockScreen } from '../screens/auth/LocalUnlockScreen';
import { QrScannerScreen } from '../screens/qr/QrScannerScreen';
import { WebLoginApprovalScreen } from '../screens/qr/WebLoginApprovalScreen';
import { WebSignInCodeScreen } from '../screens/qr/WebSignInCodeScreen';
import { MyPropertiesScreen } from '../screens/properties/MyPropertiesScreen';
import { RoomDetailsScreen } from '../screens/rooms/RoomDetailsScreen';
import { AllDevicesScreen } from '../screens/devices/AllDevicesScreen';
import { DeviceDetailsScreen } from '../screens/devices/DeviceDetailsScreen';
import { ScenesScreen } from '../screens/scenes/ScenesScreen';
import { SceneFormScreen } from '../screens/scenes/SceneFormScreen';
import { SceneDetailsScreen } from '../screens/scenes/SceneDetailsScreen';
import { AutomationFormScreen } from '../screens/automations/AutomationFormScreen';
import { AutomationDetailsScreen } from '../screens/automations/AutomationDetailsScreen';
import { ScheduleFormScreen } from '../screens/schedules/ScheduleFormScreen';
import { ScheduleDetailsScreen } from '../screens/schedules/ScheduleDetailsScreen';
import { ActivityScreen } from '../screens/activity/ActivityScreen';
import { ActivityDetailsScreen } from '../screens/activity/ActivityDetailsScreen';
import { RecommendationsScreen } from '../screens/recommendations/RecommendationsScreen';
import { AssistantScreen } from '../screens/assistant/AssistantScreen';
import { SecuritySessionsScreen } from '../screens/profile/SecuritySessionsScreen';
import { RootStackParamList } from './types';
import { useAuthStore } from '../auth/auth-store';

import { CasahostBrandLogo } from '../components/brand/CasahostLogo';

const Stack = createNativeStackNavigator<RootStackParamList>();

// Branded startup bootstrap view (prevents flash of wrong screen)
const BootstrapLoadingScreen: React.FC = () => {
  return (
    <View style={styles.bootstrapContainer} testID="bootstrap-loading-screen" accessibilityLabel="Starting CASAHOST">
      <CasahostBrandLogo size="lg" />
      <ActivityIndicator size="small" color="#FF5A0A" style={styles.bootstrapSpinner} />
    </View>
  );
};

export const RootNavigator: React.FC = () => {
  const sessionState = useAuthStore((s) => s.sessionState);
  const authenticatedUser = useAuthStore((s) => s.user);
  const bootstrapSession = useAuthStore((s) => s.bootstrapSession);
  const lockSession = useAuthStore((s) => s.lockSession);
  // A mounted navigator owns one bootstrap attempt. Initial authenticated
  // mounts are already past bootstrap, so a transient state update cannot
  // start the cold-session workflow again.
  const bootstrapStarted = useRef(sessionState !== 'BOOTSTRAPPING' || authenticatedUser != null);

  useEffect(() => {
    if (__DEV__) {
      console.log('[M2-IOS] RootNavigator sessionState:', sessionState);
    }
    if (sessionState === 'BOOTSTRAPPING' && !bootstrapStarted.current) {
      bootstrapStarted.current = true;
      void bootstrapSession();
    }
  }, [sessionState, bootstrapSession]);

  // Treat a backgrounded app like a fresh resume: the encrypted server
  // session remains available, while the local unlock gate is shown again.
  // Deliberate logout still clears the server credentials and routes to Login.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if ((nextState === 'background' || nextState === 'inactive') && useAuthStore.getState().sessionState === 'UNLOCKED') {
        lockSession();
      }
    });
    return () => subscription.remove();
  }, [lockSession]);

  // BOOTSTRAPPING is a cold-session state, not a navigation state. During a
  // legitimate authenticated lifecycle reconciliation the store can briefly
  // retain the current principal while the session is checked; keep the
  // mounted shell in that case so a route change never flashes the branded
  // bootstrap screen. A truly cold start still has no principal and receives
  // the full startup treatment below.
  const shouldShowBootstrapLoader = sessionState === 'BOOTSTRAPPING' && authenticatedUser == null;

  if (shouldShowBootstrapLoader) {
    return <BootstrapLoadingScreen />;
  }

  return (
    <NavigationContainer>
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
          animation: 'fade',
        }}
      >
        {sessionState === 'NO_SESSION' ||
        sessionState === 'ACTIVATING' ||
        sessionState === 'PIN_SETUP_REQUIRED' ? (
          // Unauthenticated Flow
          <>
            <Stack.Screen name="Activation" component={ActivationScreen} />
          </>
        ) : sessionState === 'LOGIN_REQUIRED' ||
          sessionState === 'SESSION_EXPIRED' ||
          sessionState === 'LOGGING_OUT' ? (
          // Existing installation sign-in flow.  QR login belongs to the
          // authenticated Security & Sessions surface, never activation.
          <>
            <Stack.Screen name="Login" component={LoginScreen} />
            <Stack.Screen name="Activation" component={ActivationScreen} />
          </>
        ) : sessionState === 'LOCKED' || sessionState === 'UNLOCKING' ? (
          // Local App Unlock Gate
          <Stack.Screen name="LocalUnlock" component={LocalUnlockScreen} />
        ) : (
          // Authenticated Shell (UNLOCKED)
          <>
            <Stack.Screen name="Main" component={BottomTabNavigator} />
            <Stack.Screen name="Activity" component={ActivityScreen} options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="ActivityDetails" component={ActivityDetailsScreen} options={{ animation: 'slide_from_right' }} />
            <Stack.Screen
              name="SecuritySessions"
              component={SecuritySessionsScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="QrScanner"
              component={QrScannerScreen}
              options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }}
            />
            <Stack.Screen
              name="WebLoginApproval"
              component={WebLoginApprovalScreen}
              options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }}
            />
            <Stack.Screen
              name="WebSignInCode"
              component={WebSignInCodeScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="MyProperties"
              component={MyPropertiesScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="RoomDetails"
              component={RoomDetailsScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="AllDevices"
              component={AllDevicesScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="DeviceDetails"
              component={DeviceDetailsScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="Scenes"
              component={ScenesScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="SceneCreate"
              component={SceneFormScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="SceneEdit"
              component={SceneFormScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="SceneDetails"
              component={SceneDetailsScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="AutomationCreate"
              component={AutomationFormScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="AutomationEdit"
              component={AutomationFormScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="AutomationDetails"
              component={AutomationDetailsScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="ScheduleCreate"
              component={ScheduleFormScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="ScheduleEdit"
              component={ScheduleFormScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="ScheduleDetails"
              component={ScheduleDetailsScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="Recommendations"
              component={RecommendationsScreen}
              options={{ animation: 'slide_from_right' }}
            />
            {(authenticatedUser?.role === 'OWNER' || authenticatedUser?.role === 'VIP_OWNER') && (
              <Stack.Screen
                name="Assistant"
                component={AssistantScreen}
                options={{ animation: 'slide_from_right' }}
              />
            )}
            {__DEV__ && (
              <Stack.Screen
                name="Showcase"
                component={DevelopmentShowcaseScreen}
                options={{ presentation: 'modal' }}
              />
            )}
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
};

const styles = StyleSheet.create({
  bootstrapContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  bootstrapLogo: {
    width: 140,
    height: 70,
  },
  bootstrapSpinner: {
    marginTop: 24,
  },
});
