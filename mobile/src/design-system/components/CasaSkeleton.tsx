import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet, ViewStyle } from 'react-native';
import { colors } from '../tokens/colors';
import { radii } from '../tokens/radii';

export interface CasaSkeletonProps {
  width?: number | `${number}%`;
  height?: number;
  borderRadius?: number;
  circle?: boolean;
  style?: ViewStyle;
}

/**
 * CasaSkeleton
 * 
 * Pulsing skeleton placeholder for luxury loading states across cards, headers, and lists.
 */
export const CasaSkeleton: React.FC<CasaSkeletonProps> = ({
  width = '100%',
  height = 16,
  borderRadius = radii.sm,
  circle = false,
  style,
}) => {
  const [opacityAnim] = useState(() => new Animated.Value(0.35));

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(opacityAnim, {
          toValue: 0.85,
          duration: 750,
          useNativeDriver: true,
        }),
        Animated.timing(opacityAnim, {
          toValue: 0.35,
          duration: 750,
          useNativeDriver: true,
        }),
      ])
    );
    animation.start();

    return () => animation.stop();
  }, [opacityAnim]);

  const computedRadius = circle ? radii.pill : borderRadius;
  const computedHeight = circle && typeof width === 'number' ? width : height;

  return (
    <Animated.View
      style={[
        styles.skeleton,
        {
          width,
          height: computedHeight,
          borderRadius: computedRadius,
          opacity: opacityAnim,
        },
        style,
      ]}
    />
  );
};

const styles = StyleSheet.create({
  skeleton: {
    backgroundColor: colors.shimmerBase,
  },
});

