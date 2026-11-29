/**
 * CASAHOST Owner Mobile — Room Card Luxury Particle Effect
 * 
 * Elegant, subtle, enterprise-grade ambient particle shimmer for luxury room cards.
 * Renders floating micro-specs of warm amber and soft golden light with gentle
 * breathing opacity and drift motion.
 * 
 * Performance characteristics:
 * - Pure React Native Animated with nativeDriver
 * - Lightweight footprint (4 micro-particles per card)
 * - pointerEvents="none" so touches pass through instantly
 */

import React, { useEffect, useMemo } from 'react';
import { View, StyleSheet, Animated, Easing, DimensionValue } from 'react-native';

interface ParticleConfig {
  x: DimensionValue;
  y: DimensionValue;
  size: number;
  color: string;
  duration: number;
  delay: number;
}

const PARTICLES: ParticleConfig[] = [
  { x: '78%', y: '25%', size: 3.5, color: '#FF5A0A', duration: 3200, delay: 0 },
  { x: '88%', y: '65%', size: 2.5, color: '#F59E0B', duration: 4000, delay: 600 },
  { x: '62%', y: '78%', size: 2.0, color: '#FF7A29', duration: 3600, delay: 1200 },
  { x: '92%', y: '18%', size: 1.8, color: '#FF5A0A', duration: 4400, delay: 1800 },
];

export const RoomCardParticles: React.FC = () => {
  const anims = useMemo(() => PARTICLES.map(() => new Animated.Value(0)), []);

  useEffect(() => {
    const loops = anims.map((anim, idx) => {
      return Animated.loop(
        Animated.sequence([
          Animated.delay(PARTICLES[idx].delay),
          Animated.timing(anim, {
            toValue: 1,
            duration: PARTICLES[idx].duration,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(anim, {
            toValue: 0,
            duration: PARTICLES[idx].duration,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
        ])
      );
    });

    loops.forEach((loop) => loop.start());

    return () => {
      loops.forEach((loop) => loop.stop());
    };
  }, [anims]);

  return (
    <View style={styles.container} pointerEvents="none">
      {PARTICLES.map((p, idx) => {
        const anim = anims[idx];

        const translateY = anim.interpolate({
          inputRange: [0, 1],
          outputRange: [0, -6],
        });

        const opacity = anim.interpolate({
          inputRange: [0, 0.5, 1],
          outputRange: [0.08, 0.28, 0.08],
        });

        const scale = anim.interpolate({
          inputRange: [0, 0.5, 1],
          outputRange: [0.8, 1.2, 0.8],
        });

        return (
          <Animated.View
            key={idx}
            style={[
              styles.particle,
              {
                left: p.x,
                top: p.y,
                width: p.size,
                height: p.size,
                borderRadius: p.size / 2,
                backgroundColor: p.color,
                opacity,
                transform: [{ translateY }, { scale }],
              },
            ]}
          />
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    overflow: 'hidden',
    borderRadius: 20,
  },
  particle: {
    position: 'absolute',
    shadowColor: '#FF5A0A',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.4,
    shadowRadius: 3,
  },
});
