/**
 * CASAHOST Owner Mobile — Focused Polling Hook
 * 
 * Strict Mandates #2 & #3 adherence:
 * - Returns intervalMs ONLY when the screen is navigation-focused AND app is active in foreground.
 * - Prevents hidden screens and backgrounded app from emitting any polling requests.
 * - Expected background periodic device polling: EXACTLY 0.
 * - Clean fallback when rendered outside NavigationContainer (e.g. isolated test environments).
 */

import { useState, useEffect, useContext } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { NavigationContext } from '@react-navigation/native';

/**
 * Gates a polling interval so it only fires when:
 * 1. The React Navigation screen is currently focused and visible.
 * 2. The React Native AppState is currently 'active' (foreground).
 * 
 * Returns `intervalMs` when active and visible, or `false` when hidden or backgrounded.
 */
export function useFocusedPollingInterval(intervalMs: number): number | false {
  const navigation = useContext(NavigationContext);
  const [isScreenFocused, setIsScreenFocused] = useState<boolean>(() => {
    return navigation && typeof navigation.isFocused === 'function' ? navigation.isFocused() : true;
  });
  const [isAppActive, setIsAppActive] = useState<boolean>(
    () => AppState.currentState !== 'background' && AppState.currentState !== 'inactive'
  );

  useEffect(() => {
    if (!navigation || typeof navigation.addListener !== 'function') return;

    const unsubscribeFocus = navigation.addListener('focus', () => {
      setIsScreenFocused(true);
    });
    const unsubscribeBlur = navigation.addListener('blur', () => {
      setIsScreenFocused(false);
    });

    return () => {
      unsubscribeFocus();
      unsubscribeBlur();
    };
  }, [navigation]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (status: AppStateStatus) => {
      setIsAppActive(status === 'active');
    });
    return () => {
      sub.remove();
    };
  }, []);

  return isScreenFocused && isAppActive ? intervalMs : false;
}
