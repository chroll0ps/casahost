/**
 * CASAHOST Owner Mobile — Room Type Thumbnail Graphic
 * 
 * Clean stylized vector illustration representing room categories (Living, Bedroom,
 * Kitchen, Bathroom, Office, etc.) used strictly as generic visual fallback per Mandate #6.
 */

import React from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import Svg, { Rect, Path, Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import { RoomType } from '../../types/room';

interface RoomTypeThumbnailProps {
  type?: RoomType | string;
  width?: number;
  height?: number;
  style?: ViewStyle;
}

export const RoomTypeThumbnail: React.FC<RoomTypeThumbnailProps> = ({
  type = 'OTHER',
  width = 96,
  height = 72,
  style,
}) => {
  const normType = (type || '').toUpperCase();

  // Pick themed gradient based on room archetype
  let gradStart = '#F3F4F6';
  let gradEnd = '#E5E7EB';
  let accentColor = '#9CA3AF';

  if (normType.includes('LIVING')) {
    gradStart = '#FBF7F0';
    gradEnd = '#ECE4D8';
    accentColor = '#B89B72';
  } else if (normType.includes('BEDROOM')) {
    gradStart = '#F5F3FF';
    gradEnd = '#E0E7FF';
    accentColor = '#818CF8';
  } else if (normType.includes('KITCHEN') || normType.includes('DINING')) {
    gradStart = '#F0FDF4';
    gradEnd = '#DCFCE7';
    accentColor = '#4ADE80';
  } else if (normType.includes('BATHROOM')) {
    gradStart = '#F0F9FF';
    gradEnd = '#E0F2FE';
    accentColor = '#38BDF8';
  } else if (normType.includes('OFFICE')) {
    gradStart = '#FFF7ED';
    gradEnd = '#FFEDD5';
    accentColor = '#FB923C';
  } else if (normType.includes('TERRACE')) {
    gradStart = '#FEFCE8';
    gradEnd = '#FEF08A';
    accentColor = '#EAB308';
  }

  return (
    <View style={[styles.container, { width, height, borderRadius: 12 }, style]}>
      <Svg width={width} height={height} viewBox="0 0 96 72" fill="none">
        <Defs>
          <LinearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor={gradStart} />
            <Stop offset="100%" stopColor={gradEnd} />
          </LinearGradient>
        </Defs>

        {/* Background rounded rect */}
        <Rect width="96" height="72" rx="12" fill="url(#bgGrad)" />

        {normType.includes('BEDROOM') ? (
          // Stylized Bed Vector
          <>
            <Rect x="20" y="24" width="56" height="14" rx="4" fill="#FFFFFF" opacity={0.9} />
            <Rect x="24" y="38" width="48" height="20" rx="3" fill={accentColor} opacity={0.4} />
            <Rect x="28" y="26" width="18" height="8" rx="2" fill="#FFFFFF" />
            <Rect x="50" y="26" width="18" height="8" rx="2" fill="#FFFFFF" />
          </>
        ) : normType.includes('KITCHEN') ? (
          // Stylized Kitchen Counter & Pendant Light
          <>
            <Path d="M 48 10 L 48 24" stroke={accentColor} strokeWidth="1.5" />
            <Circle cx="48" cy="26" r="5" fill="#F59E0B" opacity={0.8} />
            <Rect x="16" y="42" width="64" height="18" rx="3" fill="#FFFFFF" opacity={0.9} />
            <Rect x="22" y="46" width="22" height="10" rx="2" fill={accentColor} opacity={0.3} />
            <Rect x="52" y="46" width="22" height="10" rx="2" fill={accentColor} opacity={0.3} />
          </>
        ) : normType.includes('BATHROOM') ? (
          // Stylized Vanity & Round Mirror
          <>
            <Circle cx="48" cy="26" r="14" fill="#FFFFFF" stroke={accentColor} strokeWidth="1.5" />
            <Rect x="24" y="44" width="48" height="16" rx="3" fill="#FFFFFF" opacity={0.9} />
            <Rect x="36" y="40" width="24" height="5" rx="2" fill={accentColor} opacity={0.4} />
          </>
        ) : normType.includes('OFFICE') ? (
          // Stylized Desk & Monitor
          <>
            <Rect x="38" y="20" width="20" height="14" rx="2" fill="#374151" opacity={0.8} />
            <Rect x="46" y="34" width="4" height="6" fill="#4B5563" />
            <Rect x="20" y="40" width="56" height="5" rx="1.5" fill="#FFFFFF" />
            <Rect x="24" y="45" width="4" height="15" fill="#9CA3AF" />
            <Rect x="68" y="45" width="4" height="15" fill="#9CA3AF" />
          </>
        ) : (
          // Default / Living Room (Sofa & Coffee Table)
          <>
            <Rect x="18" y="32" width="60" height="18" rx="4" fill="#FFFFFF" opacity={0.9} />
            <Rect x="14" y="35" width="8" height="15" rx="3" fill={accentColor} opacity={0.6} />
            <Rect x="74" y="35" width="8" height="15" rx="3" fill={accentColor} opacity={0.6} />
            <Rect x="32" y="54" width="32" height="6" rx="2" fill="#E5E7EB" />
          </>
        )}
      </Svg>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
});

