/**
 * CASAHOST Owner Mobile — Flagship iOS Schedule Notification Banner
 * 
 * Renders an Apple iOS system style dynamic notification banner when
 * an upcoming schedule is 1 minute away from execution.
 * 
 * Offers an actionable choice: [Keep & Run] vs [Skip This Time].
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bell, Clock, X, FastForward, CheckCircle2 } from 'lucide-react-native';
import {
  ScheduleAlertData,
  scheduleNotificationService,
} from '../../services/schedule-notification-service';

export interface IosScheduleNotificationBannerProps {
  onSkip?: (scheduleId: number) => void;
  onKeep?: (scheduleId: number) => void;
}

export const IosScheduleNotificationBanner: React.FC<IosScheduleNotificationBannerProps> = ({
  onSkip,
  onKeep,
}) => {
  let insets = { top: 12, bottom: 0, left: 0, right: 0 };
  try {
    const safeInsets = useSafeAreaInsets();
    if (safeInsets) insets = safeInsets;
  } catch {
    // fallback for environments without SafeAreaProvider
  }
  const [alert, setAlert] = useState<ScheduleAlertData | null>(null);
  const [isActionInProgress, setIsActionInProgress] = useState(false);
  const isMountedRef = useRef(true);

  const translateY = useRef(new Animated.Value(-160)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const autoDismissTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentAnimationRef = useRef<Animated.CompositeAnimation | null>(null);

  const useNativeDriver = Platform.OS !== 'web' && process.env.NODE_ENV !== 'test';

  useEffect(() => {
    isMountedRef.current = true;
    const unsubscribe = scheduleNotificationService.subscribeActiveAlert((newAlert) => {
      if (!isMountedRef.current) return;
      if (newAlert) {
        setAlert(newAlert);
        setIsActionInProgress(false);
        // Animate in
        currentAnimationRef.current?.stop();
        currentAnimationRef.current = Animated.parallel([
          Animated.spring(translateY, {
            toValue: 0,
            useNativeDriver,
            tension: 65,
            friction: 10,
          }),
          Animated.timing(opacity, {
            toValue: 1,
            duration: 220,
            useNativeDriver,
          }),
        ]);
        currentAnimationRef.current.start();

        // Auto dismiss after 10 seconds (in production)
        if (autoDismissTimer.current) clearTimeout(autoDismissTimer.current);
        if (process.env.NODE_ENV !== 'test') {
          autoDismissTimer.current = setTimeout(() => {
            dismissBanner();
          }, 10000);
        }
      } else {
        dismissBanner();
      }
    });

    return () => {
      isMountedRef.current = false;
      currentAnimationRef.current?.stop();
      unsubscribe();
      if (autoDismissTimer.current) clearTimeout(autoDismissTimer.current);
    };
  }, []);

  const dismissBanner = () => {
    if (autoDismissTimer.current) {
      clearTimeout(autoDismissTimer.current);
      autoDismissTimer.current = null;
    }
    currentAnimationRef.current?.stop();
    currentAnimationRef.current = Animated.parallel([
      Animated.timing(translateY, {
        toValue: -160,
        duration: 200,
        useNativeDriver,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 180,
        useNativeDriver,
      }),
    ]);
    currentAnimationRef.current.start(() => {
      if (isMountedRef.current) {
        setAlert(null);
        setIsActionInProgress(false);
      }
      scheduleNotificationService.dismissActiveAlert();
    });
  };

  const handleSkipPress = async () => {
    if (!alert || isActionInProgress) return;
    setIsActionInProgress(true);
    const scheduleId = alert.scheduleId;
    if (onSkip) {
      onSkip(scheduleId);
    }
    await scheduleNotificationService.handleSkip(scheduleId);
    dismissBanner();
  };

  const handleKeepPress = () => {
    if (!alert || isActionInProgress) return;
    setIsActionInProgress(true);
    const scheduleId = alert.scheduleId;
    if (onKeep) {
      onKeep(scheduleId);
    }
    scheduleNotificationService.handleKeep(scheduleId);
    dismissBanner();
  };

  // PanResponder to allow user to swipe up to dismiss
  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gestureState) => gestureState.dy < -6,
      onPanResponderMove: (_, gestureState) => {
        if (gestureState.dy < 0) {
          translateY.setValue(gestureState.dy);
        }
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dy < -25) {
          dismissBanner();
        } else {
          Animated.spring(translateY, {
            toValue: 0,
            useNativeDriver: true,
            bounciness: 4,
          }).start();
        }
      },
    })
  ).current;

  if (!alert) return null;

  return (
    <Animated.View
      style={[
        styles.outerContainer,
        {
          top: Math.max(insets.top, 12) + (Platform.OS === 'android' ? 8 : 4),
          transform: [{ translateY }],
          opacity,
        },
      ]}
      {...panResponder.panHandlers}
      testID="ios-schedule-notification-banner"
    >
      <View style={styles.cardContainer}>
        {/* iOS Glass Header Row */}
        <View style={styles.headerRow}>
          <View style={styles.appIdentityRow}>
            {/* Casahost Luxury Crest / Clock Badge */}
            <View style={styles.appIconWrapper}>
              <Clock size={13} color="#FF5A0A" strokeWidth={2.4} />
            </View>
            <Text style={styles.appName}>CASAHOST</Text>
            <Text style={styles.headerDot}>·</Text>
            <View style={styles.timeBadge}>
              <Text style={styles.timeBadgeText}>In 1 min</Text>
            </View>
          </View>

          <TouchableOpacity
            onPress={dismissBanner}
            style={styles.closeBtn}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityLabel="Dismiss notification"
          >
            <X size={14} color="rgba(255, 255, 255, 0.5)" strokeWidth={2.2} />
          </TouchableOpacity>
        </View>

        {/* Content Body */}
        <View style={styles.bodyContent}>
          <Text style={styles.bannerTitle} numberOfLines={1}>
            {alert.scheduleName}
          </Text>
          <Text style={styles.bannerSubtitle} numberOfLines={2}>
            {alert.sceneName ? `Scene "${alert.sceneName}"` : 'Scheduled scene'} runs at {alert.localTime}.
            Keep this run or skip?
          </Text>
        </View>

        {/* Action Choice Buttons Row: [Skip This Time] vs [Keep & Run] */}
        <View style={styles.actionsRow}>
          {/* SKIP BUTTON */}
          <TouchableOpacity
            style={[styles.actionBtn, styles.skipBtn]}
            onPress={handleSkipPress}
            activeOpacity={0.78}
            disabled={isActionInProgress}
            testID="ios-banner-skip-button"
            accessibilityLabel="Skip schedule this time"
          >
            <FastForward size={14} color="#F87171" strokeWidth={2.2} style={{ marginRight: 6 }} />
            <Text style={styles.skipBtnText}>Skip This Time</Text>
          </TouchableOpacity>

          {/* KEEP BUTTON */}
          <TouchableOpacity
            style={[styles.actionBtn, styles.keepBtn]}
            onPress={handleKeepPress}
            activeOpacity={0.82}
            disabled={isActionInProgress}
            testID="ios-banner-keep-button"
            accessibilityLabel="Keep and run schedule"
          >
            <CheckCircle2 size={14} color="#FFFFFF" strokeWidth={2.4} style={{ marginRight: 6 }} />
            <Text style={styles.keepBtnText}>Keep & Run</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  outerContainer: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 9999,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.42,
    shadowRadius: 24,
    elevation: 16,
  },
  cardContainer: {
    backgroundColor: 'rgba(22, 24, 29, 0.95)',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    paddingHorizontal: 16,
    paddingTop: 13,
    paddingBottom: 14,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  appIdentityRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  appIconWrapper: {
    width: 20,
    height: 20,
    borderRadius: 6,
    backgroundColor: 'rgba(255, 90, 10, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 7,
    borderWidth: 1,
    borderColor: 'rgba(255, 90, 10, 0.32)',
  },
  appName: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: 'rgba(255, 255, 255, 0.65)',
    textTransform: 'uppercase',
  },
  headerDot: {
    color: 'rgba(255, 255, 255, 0.35)',
    marginHorizontal: 6,
    fontSize: 12,
  },
  timeBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
    backgroundColor: 'rgba(245, 158, 11, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.4)',
  },
  timeBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#FBBF24',
    letterSpacing: 0.2,
  },
  closeBtn: {
    padding: 3,
  },
  bodyContent: {
    marginBottom: 12,
  },
  bannerTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.1,
    marginBottom: 3,
  },
  bannerSubtitle: {
    fontSize: 13,
    color: 'rgba(255, 255, 255, 0.8)',
    lineHeight: 18,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 12,
  },
  skipBtn: {
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.38)',
  },
  skipBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#F87171',
    letterSpacing: 0.2,
  },
  keepBtn: {
    backgroundColor: '#FF5A0A',
    shadowColor: '#FF5A0A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.38,
    shadowRadius: 8,
    elevation: 4,
  },
  keepBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },
});
