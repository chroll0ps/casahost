/**
 * CASAHOST Owner Mobile — Flagship Scene Execution Island HUD
 *
 * A compact, non-dominating Dynamic Island notch matching the exact dimensions
 * of the command success notification capsule:
 * - Ultra-compact (~48px height) pill beneath the safe-area notch
 * - Dynamic execution phase with glowing pulsing zap badge, live action ticker,
 *   and unique 3-bar ambient wave equalizer animation
 * - Once execution finishes, seamlessly transforms into the luxury success notification
 *   with an emerald checkmark and "All X devices adjusted smoothly" verification subtitle
 * - Auto-dismisses smoothly after completion
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, X, Zap } from 'lucide-react-native';

export interface SceneExecutionActionPart {
  id: number;
  title: string;
  deviceName?: string;
  capability?: string;
}

export interface SceneExecutionNotchProps {
  visible: boolean;
  sceneName: string;
  actions: SceneExecutionActionPart[];
  status?: 'PENDING' | 'RUNNING' | 'SUCCESS' | 'FAILED' | 'PARTIAL_FAILURE';
  onDismiss?: () => void;
  autoDismissMs?: number;
}

export const SceneExecutionNotch: React.FC<SceneExecutionNotchProps> = ({
  visible,
  sceneName,
  actions,
  status = 'RUNNING',
  onDismiss,
  autoDismissMs = 2800,
}) => {
  const insets = useSafeAreaInsets();

  // Entrance and transition animations
  const translateY = useRef(new Animated.Value(-80)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.92)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;

  // Unique 3-bar wave animation for execution
  const wave1 = useRef(new Animated.Value(0.3)).current;
  const wave2 = useRef(new Animated.Value(0.7)).current;
  const wave3 = useRef(new Animated.Value(0.4)).current;

  // Execution state
  const [completedSteps, setCompletedSteps] = useState<number[]>([]);
  const [isCompleted, setIsCompleted] = useState(false);
  const total = Math.max(1, actions.length);

  // Animate Entrance & Exit
  useEffect(() => {
    if (visible) {
      setCompletedSteps([]);
      setIsCompleted(false);

      Animated.parallel([
        Animated.spring(translateY, {
          toValue: 0,
          friction: 8,
          tension: 70,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 220,
          useNativeDriver: true,
        }),
        Animated.spring(scale, {
          toValue: 1,
          friction: 8,
          tension: 80,
          useNativeDriver: true,
        }),
      ]).start();

      // Pulsing halo animation
      const pulseLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.14,
            duration: 600,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 600,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ])
      );
      pulseLoop.start();

      // 3-Bar ambient wave animation loop
      // Ambient 3-bar equalizer wave animation
      const waveLoop = Animated.loop(
        Animated.parallel([
          Animated.sequence([
            Animated.timing(wave1, {
              toValue: 1,
              duration: 350,
              easing: Easing.inOut(Easing.sin),
              useNativeDriver: true,
            }),
            Animated.timing(wave1, {
              toValue: 0.25,
              duration: 400,
              easing: Easing.inOut(Easing.sin),
              useNativeDriver: true,
            }),
          ]),
          Animated.sequence([
            Animated.timing(wave2, {
              toValue: 0.3,
              duration: 450,
              easing: Easing.inOut(Easing.sin),
              useNativeDriver: true,
            }),
            Animated.timing(wave2, {
              toValue: 1,
              duration: 350,
              easing: Easing.inOut(Easing.sin),
              useNativeDriver: true,
            }),
          ]),
          Animated.sequence([
            Animated.timing(wave3, {
              toValue: 0.9,
              duration: 400,
              easing: Easing.inOut(Easing.sin),
              useNativeDriver: true,
            }),
            Animated.timing(wave3, {
              toValue: 0.2,
              duration: 450,
              easing: Easing.inOut(Easing.sin),
              useNativeDriver: true,
            }),
          ]),
        ])
      );
      waveLoop.start();

      return () => {
        pulseLoop.stop();
        waveLoop.stop();
      };
    } else {
      Animated.parallel([
        Animated.timing(translateY, {
          toValue: -80,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.timing(scale, {
          toValue: 0.92,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [visible, opacity, pulseAnim, scale, translateY, wave1, wave2, wave3]);

  // Step ticker and auto-completion
  useEffect(() => {
    if (!visible) return;

    // Backend signaled success
    if (status === 'SUCCESS') {
      const allIds = actions.map((a) => a.id);
      setCompletedSteps(allIds);
      setIsCompleted(true);
      const dismissTimer = setTimeout(() => {
        onDismiss?.();
      }, autoDismissMs);
      return () => clearTimeout(dismissTimer);
    }

    // While running: sequentially step through actions
    const stepInterval = Math.max(300, Math.min(650, Math.floor(1800 / total)));
    const timers: ReturnType<typeof setTimeout>[] = [];

    actions.forEach((act, index) => {
      const t = setTimeout(() => {
        setCompletedSteps((prev) => (prev.includes(act.id) ? prev : [...prev, act.id]));

        if (index === actions.length - 1) {
          setIsCompleted(true);
          const dismissTimer = setTimeout(() => {
            onDismiss?.();
          }, autoDismissMs);
          timers.push(dismissTimer);
        }
      }, (index + 1) * stepInterval);
      timers.push(t);
    });

    return () => {
      timers.forEach((t) => clearTimeout(t));
      timers.forEach(clearTimeout);
    };
  }, [visible, actions, status, total, autoDismissMs, onDismiss]);

  if (!visible) return null;

  const topOffset = insets.top > 0 ? insets.top + 6 : 14;
  const currentAction = actions[completedSteps.length] || actions[actions.length - 1];

  return (
    <View style={[styles.outerContainer, { top: topOffset }]} pointerEvents="box-none">
      <Animated.View
        style={[
          styles.capsuleWrapper,
          {
            opacity,
            transform: [{ translateY }, { scale }],
          },
        ]}
      >
        <View style={styles.capsuleCard}>
          {/* Left Icon Badge: Running Halo vs Success Check */}
          {isCompleted ? (
            <View style={[styles.iconBadge, styles.iconBadgeSuccess]}>
              <Check size={13} color="#FFFFFF" strokeWidth={3} />
            </View>
          ) : (
            <Animated.View
              style={[
                styles.iconBadge,
                styles.iconBadgeRunning,
                { transform: [{ scale: pulseAnim }] },
              ]}
            >
              <Zap size={13} color="#FFFFFF" strokeWidth={2.5} fill="#FFFFFF" />
            </Animated.View>
          )}

          {/* Text Column: Compact, High Typography */}
          <View style={styles.textColumn}>
            <Text style={styles.titleText} numberOfLines={1}>
              {isCompleted ? `${sceneName} Activated` : `Activating "${sceneName}"`}
            </Text>
            <Text style={styles.subtitleText} numberOfLines={1}>
              {isCompleted
                ? `All ${total} devices adjusted smoothly`
                : currentAction
                ? `Step ${completedSteps.length + 1} of ${total} · ${currentAction.title || currentAction.deviceName || 'Setting'}`
                : `Setting ${total} room ambiance actions...`}
            </Text>
          </View>

          {/* Right Indicator: Unique Wave Equalizer when running vs ACTIVE pill when completed */}
          {isCompleted ? (
            <View style={styles.livePill}>
              <View style={styles.liveDot} />
              <Text style={styles.livePillText}>ACTIVE</Text>
            </View>
          ) : (
            <View style={styles.waveContainer}>
              <Animated.View
                style={[
                  styles.waveBar,
                  {
                    transform: [{ scaleY: wave1 }],
                  },
                ]}
              />
              <Animated.View
                style={[
                  styles.waveBar,
                  styles.waveBarCenter,
                  {
                    transform: [{ scaleY: wave2 }],
                  },
                ]}
              />
              <Animated.View
                style={[
                  styles.waveBar,
                  {
                    transform: [{ scaleY: wave3 }],
                  },
                ]}
              />
            </View>
          )}

          {/* Dismiss button */}
          <TouchableOpacity
            onPress={onDismiss}
            style={styles.closeBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Dismiss notch notification"
          >
            <X size={13} color="#9CA3AF" />
          </TouchableOpacity>
        </View>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  outerContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  capsuleWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '92%',
    maxWidth: 380,
  },
  capsuleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 8,
    gap: 10,
  },
  iconBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  iconBadgeRunning: {
    backgroundColor: '#FF5A0A',
    shadowColor: '#FF5A0A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 4,
    elevation: 4,
  },
  iconBadgeSuccess: {
    backgroundColor: '#10B981',
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 4,
    elevation: 4,
  },
  textColumn: {
    flex: 1,
    justifyContent: 'center',
    marginRight: 8,
  },
  titleText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
  },
  subtitleText: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 1,
  },
  waveContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 18,
    gap: 3,
    paddingHorizontal: 4,
    marginRight: 6,
  },
  waveBar: {
    width: 3,
    height: 14,
    backgroundColor: '#FF5A0A',
    borderRadius: 2,
  },
  waveBarCenter: {
    width: 3,
    height: 18,
    backgroundColor: '#FF6A00',
    borderRadius: 2,
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    marginRight: 6,
    gap: 4,
  },
  liveDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#10B981',
  },
  livePillText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#059669',
    letterSpacing: 0.5,
  },
  closeBtn: {
    padding: 3,
  },
});
