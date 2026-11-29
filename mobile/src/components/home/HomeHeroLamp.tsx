/**
 * CASAHOST Owner Mobile — Home Hero Lamp Illustration
 * 
 * Clean vector SVG representation of the contemporary floor lamp in
 * `design-reference v3/dashbaord.png`.
 * 
 * Mandate #2 & #7: Independently constructed vector graphic.
 */

import React from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import Svg, { Path, Ellipse, Defs, LinearGradient, Stop, RadialGradient } from 'react-native-svg';

interface HomeHeroLampProps {
  width?: number;
  height?: number;
  isOn?: boolean;
  style?: ViewStyle;
}

export const HomeHeroLamp: React.FC<HomeHeroLampProps> = ({
  width = 140,
  height = 180,
  isOn = true,
  style,
}) => {
  return (
    <View style={[styles.container, { width, height }, style]}>
      <Svg width={width} height={height} viewBox="0 0 140 180" fill="none">
        <Defs>
          {/* Subtle warm glow when powered on */}
          <RadialGradient id="lampGlow" cx="50%" cy="40%" r="50%">
            <Stop offset="0%" stopColor={isOn ? '#FFF7ED' : 'transparent'} stopOpacity="0.8" />
            <Stop offset="100%" stopColor={isOn ? '#FFEDD5' : 'transparent'} stopOpacity="0" />
          </RadialGradient>
          {/* Shade ivory gradient */}
          <LinearGradient id="shadeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <Stop offset="0%" stopColor="#EDE9DF" />
            <Stop offset="30%" stopColor="#FAF7F0" />
            <Stop offset="70%" stopColor="#FFFFFF" />
            <Stop offset="100%" stopColor="#E2DFD8" />
          </LinearGradient>
          {/* Stem dark metal finish */}
          <LinearGradient id="stemGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <Stop offset="0%" stopColor="#1E2024" />
            <Stop offset="50%" stopColor="#2E3238" />
            <Stop offset="100%" stopColor="#151719" />
          </LinearGradient>
        </Defs>

        {/* Ambient Glow */}
        {isOn && <Ellipse cx="70" cy="50" rx="60" ry="45" fill="url(#lampGlow)" />}

        {/* Lamp Shade (Conical / Trapeze) */}
        <Path
          d="M 32 20 L 108 20 L 126 78 C 126 84, 14 84, 14 78 Z"
          fill="url(#shadeGrad)"
          stroke="#D8D4CA"
          strokeWidth="1"
        />

        {/* Shade bottom rim ellipse */}
        <Ellipse
          cx="70"
          cy="78"
          rx="56"
          ry="7"
          fill={isOn ? '#FFF9EE' : '#ECE8DF'}
          stroke="#D3CFC5"
          strokeWidth="0.8"
        />

        {/* Shade top rim ellipse */}
        <Ellipse cx="70" cy="20" rx="38" ry="4" fill="#E8E4DA" stroke="#D3CFC5" strokeWidth="0.8" />

        {/* Lamp Stem / Neck with flared base */}
        <Path
          d="M 68 85 L 72 85 L 72 120 C 72 135, 92 165, 98 172 L 42 172 C 48 165, 68 135, 68 120 Z"
          fill="url(#stemGrad)"
        />

        {/* Circular base pedestal */}
        <Ellipse cx="70" cy="172" rx="32" ry="5" fill="#151719" />
        <Ellipse cx="70" cy="170" rx="30" ry="4" fill="#2E3238" />
      </Svg>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});

