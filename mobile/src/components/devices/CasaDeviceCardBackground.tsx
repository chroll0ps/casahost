/**
 * CASAHOST Owner Mobile — CasaDeviceCardBackground Component
 * 
 * Oversized, low-opacity (0.06–0.08) decorative category pictogram:
 * - Rendered as absolute watermark behind device card
 * - Zero interference with touch targets (`pointerEvents="none"`)
 * - Clipped neatly by parent card's `overflow: 'hidden'`
 * - Consistent device category pictograms
 */

import React from 'react';
import { View, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import {
  Wind,
  Lightbulb,
  Blinds,
  DoorClosed,
  Thermometer,
  Flame,
  UserCheck,
  Zap,
  Power,
  Cpu,
} from 'lucide-react-native';
import { colors } from '../../design-system/tokens/colors';

export interface CasaDeviceCardBackgroundProps {
  deviceType?: string;
  size?: number;
  opacity?: number;
  style?: StyleProp<ViewStyle>;
}

export const CasaDeviceCardBackground: React.FC<CasaDeviceCardBackgroundProps> = ({
  deviceType,
  size = 76,
  opacity = 0.07,
  style,
}) => {
  const norm = (deviceType || '').toUpperCase().trim();

  const renderIcon = () => {
    if (norm.includes('AIR') || norm.includes('AC') || norm.includes('CLIMATE') || norm.includes('HVAC')) {
      return <Wind size={size} color={colors.deviceAc} strokeWidth={1.8} />;
    }
    if (norm.includes('LIGHT') || norm.includes('LAMP')) {
      return <Lightbulb size={size} color={colors.deviceLight} strokeWidth={1.8} />;
    }
    if (norm.includes('CURTAIN') || norm.includes('SHADE') || norm.includes('BLIND')) {
      return <Blinds size={size} color={colors.deviceCurtain} strokeWidth={1.8} />;
    }
    if (norm.includes('LOCK') || norm.includes('DOOR')) {
      return <DoorClosed size={size} color={colors.deviceDoor} strokeWidth={1.8} />;
    }
    if (norm.includes('TEMP') || norm.includes('THERM')) {
      return <Thermometer size={size} color={colors.deviceTemperature} strokeWidth={1.8} />;
    }
    if (norm.includes('GAS') || norm.includes('SMOKE')) {
      return <Flame size={size} color={colors.deviceGas} strokeWidth={1.8} />;
    }
    if (norm.includes('PRESENCE') || norm.includes('MOTION')) {
      return <UserCheck size={size} color={colors.devicePresence} strokeWidth={1.8} />;
    }
    if (norm.includes('HEAT')) {
      return <Flame size={size} color={colors.deviceHeating} strokeWidth={1.8} />;
    }
    if (norm.includes('ENERGY')) {
      return <Zap size={size} color={colors.primary} strokeWidth={1.8} />;
    }
    if (norm.includes('SWITCH') || norm.includes('OUTLET')) {
      return <Power size={size} color={colors.deviceOther} strokeWidth={1.8} />;
    }
    return <Cpu size={size} color={colors.deviceOther} strokeWidth={1.8} />;
  };

  return (
    <View
      style={[styles.watermarkContainer, { opacity }, style]}
      pointerEvents="none"
      testID="casa-device-card-bg"
    >
      {renderIcon()}
    </View>
  );
};

const styles = StyleSheet.create({
  watermarkContainer: {
    position: 'absolute',
    right: -10,
    bottom: -10,
    zIndex: 0,
  },
});
