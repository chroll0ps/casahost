/**
 * CASAHOST Owner Mobile — CasaCommandIsland Component
 * 
 * Dynamic Island / notch-inspired in-app notification capsule:
 * - Rendered directly beneath status bar / notch (`insets.top + 6`)
 * - Smooth spring slide-down and fade animations
 * - Zero native dependencies (no expo-haptics)
 * - Tap to dismiss or auto-dismiss
 * - Luxury dark glass enterprise aesthetic
 */

import React, { useEffect, useState } from 'react';
import {
  Animated,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, AlertTriangle, AlertCircle, Info, X } from 'lucide-react-native';
import { useCommandFeedback, CommandFeedbackItem } from './CommandFeedbackContext';

export const CasaCommandIsland: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { activeFeedback, dismissFeedback } = useCommandFeedback();

  const [translateY] = useState(() => new Animated.Value(-80));
  const [opacity] = useState(() => new Animated.Value(0));
  const [scale] = useState(() => new Animated.Value(0.92));

  useEffect(() => {
    if (activeFeedback) {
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
  }, [activeFeedback, translateY, opacity, scale]);

  if (!activeFeedback) {
    return null;
  }

  const topOffset = insets.top > 0 ? insets.top + 6 : 14;

  const renderIcon = (type: CommandFeedbackItem['type']) => {
    switch (type) {
      case 'success':
        return (
          <View style={[styles.iconBadge, styles.iconBadgeSuccess]}>
            <Check size={13} color="#FFFFFF" strokeWidth={3} />
          </View>
        );
      case 'timeout':
        return (
          <View style={[styles.iconBadge, styles.iconBadgeWarning]}>
            <AlertTriangle size={13} color="#FFFFFF" strokeWidth={2.5} />
          </View>
        );
      case 'error':
        return (
          <View style={[styles.iconBadge, styles.iconBadgeDanger]}>
            <AlertCircle size={13} color="#FFFFFF" strokeWidth={2.5} />
          </View>
        );
      case 'info':
      default:
        return (
          <View style={[styles.iconBadge, styles.iconBadgeInfo]}>
            <Info size={13} color="#FFFFFF" strokeWidth={2.5} />
          </View>
        );
    }
  };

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
        <TouchableOpacity
          style={styles.capsuleCard}
          onPress={dismissFeedback}
          activeOpacity={0.88}
          accessibilityRole="alert"
          accessibilityLabel={`${activeFeedback.title}. ${activeFeedback.subtitle || ''}`}
        >
          {renderIcon(activeFeedback.type)}

          <View style={styles.textColumn}>
            <Text style={styles.titleText} numberOfLines={1}>
              {activeFeedback.title}
            </Text>
            {activeFeedback.subtitle ? (
              <Text style={styles.subtitleText} numberOfLines={1}>
                {activeFeedback.subtitle}
              </Text>
            ) : null}
          </View>

          <View style={styles.dismissButton}>
            <X size={13} color="#9CA3AF" strokeWidth={2} />
          </View>
        </TouchableOpacity>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  outerContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 9999,
  },
  capsuleWrapper: {
    width: '90%',
    maxWidth: 380,
  },
  capsuleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#17191D',
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: 16,
    elevation: 10,
    gap: 10,
  },
  iconBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBadgeSuccess: {
    backgroundColor: '#20B15A',
  },
  iconBadgeWarning: {
    backgroundColor: '#F59E0B',
  },
  iconBadgeDanger: {
    backgroundColor: '#EF4444',
  },
  iconBadgeInfo: {
    backgroundColor: '#3B82F6',
  },
  textColumn: {
    flex: 1,
    justifyContent: 'center',
  },
  titleText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.2,
  },
  subtitleText: {
    fontSize: 11,
    color: '#9CA3AF',
    marginTop: 1,
  },
  dismissButton: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
