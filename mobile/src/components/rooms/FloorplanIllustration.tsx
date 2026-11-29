/**
 * CASAHOST Owner Mobile — Floorplan Decorative Illustration
 * 
 * Generic architectural isometric illustration matching the hero card layout
 * in `design-reference v3/all rooms.png`.
 * 
 * Mandates #1 & #7:
 * - Independently constructed vector graphic.
 * - Clearly decorative architectural visual (not presented as real property layout).
 */

import React from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import Svg, {
  Path,
  Circle,
  Defs,
  LinearGradient,
  Stop,
  G,
} from 'react-native-svg';

interface FloorplanIllustrationProps {
  width?: number;
  height?: number;
  style?: ViewStyle;
}

export const FloorplanIllustration: React.FC<FloorplanIllustrationProps> = ({
  width = 175,
  height = 135,
  style,
}) => {
  return (
    <View
      style={[styles.container, { width, height }, style]}
      accessibilityRole="image"
      accessibilityLabel="Decorative architectural floorplan illustration"
    >
      <Svg width={width} height={height} viewBox="0 0 175 135" fill="none">
        <Defs>
          <LinearGradient id="wallExt" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#E5E7EB" />
            <Stop offset="100%" stopColor="#D1D5DB" />
          </LinearGradient>
          <LinearGradient id="floorWood" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#F6E7D8" />
            <Stop offset="100%" stopColor="#EAD2BC" />
          </LinearGradient>
          <LinearGradient id="innerWall" x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="0%" stopColor="#FFFFFF" />
            <Stop offset="100%" stopColor="#F3F4F6" />
          </LinearGradient>
        </Defs>

        {/* Outer Isometric Floor Base */}
        <Path
          d="M 88 12 L 165 52 L 95 125 L 12 78 Z"
          fill="url(#floorWood)"
          stroke="#D1D5DB"
          strokeWidth="1"
        />

        {/* Exterior Left Wall */}
        <Path
          d="M 12 78 L 12 55 L 88 8 L 88 32 Z"
          fill="url(#wallExt)"
        />

        {/* Exterior Right Wall */}
        <Path
          d="M 88 32 L 88 8 L 165 30 L 165 52 Z"
          fill="url(#innerWall)"
        />

        {/* Room Partition 1 (Living / Bedroom divider) */}
        <Path
          d="M 85 45 L 85 95 L 88 95 L 88 45 Z"
          fill="#D1D5DB"
        />

        {/* Room Partition 2 (Kitchen / Corridor divider) */}
        <Path
          d="M 45 65 L 125 65 L 125 68 L 45 68 Z"
          fill="#D1D5DB"
        />

        {/* Stylized Furniture - Bed block in top bedroom */}
        <Path
          d="M 105 40 L 135 55 L 125 65 L 95 50 Z"
          fill="#FFFFFF"
          stroke="#E5E7EB"
          strokeWidth="0.8"
        />

        {/* Stylized Furniture - Sofa in living area */}
        <Path
          d="M 40 75 L 70 90 L 65 98 L 35 83 Z"
          fill="#EDE9DF"
          stroke="#D3CFC5"
          strokeWidth="0.8"
        />

        {/* Room Status Pin 1 (Light - Orange) */}
        <G transform="translate(85, 25)">
          <Circle cx="0" cy="0" r="10" fill="#FFFFFF" stroke="#FF5A0A" strokeWidth="1.5" />
          <Circle cx="0" cy="0" r="4" fill="#FF5A0A" />
        </G>

        {/* Room Status Pin 2 (Climate - Coral) */}
        <G transform="translate(68, 56)">
          <Circle cx="0" cy="0" r="10" fill="#FFFFFF" stroke="#F97316" strokeWidth="1.5" />
          <Circle cx="0" cy="0" r="4" fill="#F97316" />
        </G>

        {/* Room Status Pin 3 (Security - Red) */}
        <G transform="translate(138, 48)">
          <Circle cx="0" cy="0" r="10" fill="#FFFFFF" stroke="#EF4444" strokeWidth="1.5" />
          <Circle cx="0" cy="0" r="4" fill="#EF4444" />
        </G>

        {/* Room Status Pin 4 (Door Lock - Orange) */}
        <G transform="translate(132, 85)">
          <Circle cx="0" cy="0" r="10" fill="#FFFFFF" stroke="#FF5A0A" strokeWidth="1.5" />
          <Circle cx="0" cy="0" r="4" fill="#FF5A0A" />
        </G>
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

