/**
 * CASAHOST Owner Mobile — Shared Flagship Device Toggle
 * 
 * High-performance, branded switch control for binary device power/state toggling.
 * Visual feedback for in-flight 202 ACCEPTED updates.
 */

import React, { useEffect, useState } from 'react';
import {
  TouchableOpacity,
  Animated,
  StyleSheet,
  ActivityIndicator,
  ViewStyle,
  Platform,
} from 'react-native';
import { Power } from 'lucide-react-native';
import { colors } from '../../design-system/tokens/colors';

export interface CasaDeviceToggleProps {
  value?: boolean | null;
  onValueChange: (newValue: boolean) => void;
  disabled?: boolean;
  isUpdating?: boolean;
  size?: 'sm' | 'md';
  accessibilityLabel?: string;
  style?: ViewStyle;
  testID?: string;
}

export const CasaDeviceToggle: React.FC<CasaDeviceToggleProps> = ({
  value,
  onValueChange,
  disabled = false,
  isUpdating = false,
  size = 'md',
  accessibilityLabel = 'Toggle device power',
  style,
  testID,
}) => {
  const [animatedValue] = useState(() => new Animated.Value(value === true ? 1 : 0));

  const isSmall = size === 'sm';
  const trackWidth = isSmall ? 40 : 48;
  const trackHeight = isSmall ? 24 : 28;
  const thumbSize = isSmall ? 18 : 22;
  const thumbPadding = 3;

  useEffect(() => {
    Animated.timing(animatedValue, {
      toValue: value === true ? 1 : 0,
      duration: 180,
      useNativeDriver: false,
    }).start();
  }, [value, animatedValue]);

  const thumbTranslate = animatedValue.interpolate({
    inputRange: [0, 1],
    outputRange: [thumbPadding, trackWidth - thumbSize - thumbPadding],
  });

  const trackColor = animatedValue.interpolate({
    inputRange: [0, 1],
    outputRange: ['#E6E8EC', colors.primary],
  });

  const handlePress = () => {
    if (disabled) return;
    onValueChange(value !== true);
  };

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={handlePress}
      disabled={disabled}
      accessibilityRole="switch"
        accessibilityState={{ checked: value === true, disabled }}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      style={[
        styles.container,
        { width: trackWidth, height: trackHeight },
        disabled && styles.disabled,
        style,
      ]}
    >
      <Animated.View
        style={[
          styles.track,
          {
            width: trackWidth,
            height: trackHeight,
            borderRadius: trackHeight / 2,
            backgroundColor: trackColor,
          },
        ]}
      >
        <Animated.View
          style={[
            styles.thumb,
            {
              width: thumbSize,
              height: thumbSize,
              borderRadius: thumbSize / 2,
              transform: [{ translateX: thumbTranslate }],
            },
          ]}
        >
          {isUpdating ? (
            <ActivityIndicator size="small" color={colors.primary} style={styles.spinner} />
          ) : (
            <Power
              size={isSmall ? 9 : 11}
              color={value === true ? colors.primary : '#9CA3AF'}
              strokeWidth={2.4}
            />
          )}
        </Animated.View>
      </Animated.View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  container: {
    justifyContent: 'center',
  },
  track: {
    justifyContent: 'center',
  },
  thumb: {
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 1.5 },
        shadowOpacity: 0.18,
        shadowRadius: 2.5,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  disabled: {
    opacity: 0.65,
  },
  spinner: {
    transform: [{ scale: 0.6 }],
  },
});
