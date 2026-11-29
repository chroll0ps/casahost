import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  AccessibilityInfo,
  StyleSheet,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CasaToast, CasaToastProps } from './CasaToast';

export interface CasaFloatingToastProps extends CasaToastProps {
  /** How long the feedback remains visible before it fades away. */
  durationMs?: number;
  /** Additional distance above the device safe area. */
  bottomOffset?: number;
  testID?: string;
  onDismiss?: () => void;
}

/**
 * Short-lived, screen-level feedback for security flows.  The timer is owned
 * by the component so replacement/unmount always clears it safely.
 */
export const CasaFloatingToast: React.FC<CasaFloatingToastProps> = ({
  durationMs = 2000,
  // Leave the floating navigation capsule clear on screens that use it.
  // Screens without bottom navigation still receive a comfortable lower
  // screen placement rather than a top banner.
  bottomOffset = 86,
  testID,
  onDismiss,
  style,
  ...toastProps
}) => {
  const insets = useSafeAreaInsets();
  // Keep animation values in state so React 19's refs lint rule does not
  // require reading a ref during render. They are still created exactly once
  // for the lifetime of this toast instance.
  const [opacity] = useState(() => new Animated.Value(0));
  const [translateY] = useState(() => new Animated.Value(18));
  const dismissTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let mounted = true;
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }),
      Animated.spring(translateY, { toValue: 0, useNativeDriver: true, tension: 110, friction: 14 }),
    ]).start();

    dismissTimer.current = setTimeout(() => {
      if (!mounted) return;
      Animated.parallel([
        Animated.timing(opacity, { toValue: 0, duration: 180, useNativeDriver: true }),
        Animated.timing(translateY, { toValue: 12, duration: 180, useNativeDriver: true }),
      ]).start(({ finished }) => {
        if (finished && mounted) onDismiss?.();
      });
    }, Math.max(300, durationMs));

    // Announce concise feedback without creating a second OS notification.
    void AccessibilityInfo.announceForAccessibility?.(
      [toastProps.title, toastProps.message].filter(Boolean).join('. '),
    );

    return () => {
      mounted = false;
      if (dismissTimer.current) clearTimeout(dismissTimer.current);
      dismissTimer.current = null;
      opacity.stopAnimation();
      translateY.stopAnimation();
    };
  }, [durationMs, onDismiss, opacity, toastProps.message, toastProps.title, translateY]);

  const positionStyle: ViewStyle = {
    bottom: Math.max(insets.bottom, 12) + bottomOffset,
  };

  return (
    <Animated.View
      testID={testID}
      accessibilityLiveRegion="polite"
      pointerEvents="none"
      style={[styles.host, positionStyle, { opacity, transform: [{ translateY }] }]}
    >
      <CasaToast {...toastProps} dark style={StyleSheet.flatten([styles.toast, style])} />
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 200,
    alignItems: 'center',
    paddingHorizontal: 18,
  },
  toast: {
    alignSelf: 'center',
    width: 'auto',
    maxWidth: '85%',
    backgroundColor: 'rgba(20,20,22,0.96)',
    borderRadius: 20,
    shadowColor: '#17191D',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 18,
    elevation: 8,
  },
});
