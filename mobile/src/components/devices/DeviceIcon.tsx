/**
 * CASAHOST Owner Mobile — Centralized DeviceIcon System
 * 
 * Strict implementation of Section 14 & 15:
 * - Distinct, premium pictogram per device category
 * - Semantic device color tokens from design system
 * - Accessible contrast (distinct icon shapes + balanced tone)
 * - Centralized mapping (no repetitive single accent)
 */

import React from 'react';
import { View, StyleSheet, ViewStyle, StyleProp } from 'react-native';
import {
  Wind,
  Lightbulb,
  Blinds,
  DoorClosed,
  Thermometer,
  Flame,
  UserCheck,
  Zap,
  Droplets,
  Power,
  Cpu,
  Radio,
  Fan,
} from 'lucide-react-native';

import { colors } from '../../design-system/tokens/colors';
import { DeviceType } from '../../types/device';

export interface DeviceCategoryMeta {
  color: string;
  backgroundColor: string;
  label: string;
}

/**
 * Returns stable, semantic category tokens for any device type.
 */
export function getDeviceCategoryMeta(rawType?: DeviceType | string | null): DeviceCategoryMeta {
  const normalized = (rawType || 'OTHER').toUpperCase().trim();

  switch (normalized) {
    case 'AIR_CONDITIONER':
    case 'HVAC':
    case 'AC':
      return {
        color: colors.deviceAc,
        backgroundColor: colors.deviceAcSoft,
        label: 'Air Conditioner',
      };
    case 'LIGHT':
    case 'LAMP':
      return {
        color: colors.deviceLight,
        backgroundColor: colors.deviceLightSoft,
        label: 'Lighting',
      };
    case 'CURTAIN':
    case 'SHADE':
    case 'BLINDS':
      return {
        color: colors.deviceCurtain,
        backgroundColor: colors.deviceCurtainSoft,
        label: 'Curtains',
      };
    case 'DOOR_LOCK':
    case 'LOCK':
      return {
        color: colors.deviceDoor,
        backgroundColor: colors.deviceDoorSoft,
        label: 'Door Lock',
      };
    case 'TEMPERATURE_SENSOR':
    case 'TEMPERATURE':
    case 'THERMOSTAT':
      return {
        color: colors.deviceTemperature,
        backgroundColor: colors.deviceTemperatureSoft,
        label: 'Climate & Temp',
      };
    case 'GAS_SENSOR':
    case 'GAS':
    case 'SMOKE_SENSOR':
      return {
        color: colors.deviceGas,
        backgroundColor: colors.deviceGasSoft,
        label: 'Safety & Gas',
      };
    case 'PRESENCE_SENSOR':
    case 'PRESENCE':
    case 'MOTION':
      return {
        color: colors.devicePresence,
        backgroundColor: colors.devicePresenceSoft,
        label: 'Presence',
      };
    case 'HEATING':
      return {
        color: colors.deviceHeating,
        backgroundColor: colors.deviceHeatingSoft,
        label: 'Heating',
      };
    case 'FAN':
      return {
        color: colors.deviceFan,
        backgroundColor: colors.deviceFanSoft,
        label: 'Fan',
      };
    case 'ENERGY_METER':
    case 'ENERGY':
      return {
        color: colors.primary,
        backgroundColor: colors.primarySoft,
        label: 'Energy Meter',
      };
    case 'VALVE':
      return {
        color: colors.info,
        backgroundColor: colors.infoSoft,
        label: 'Water Valve',
      };
    case 'SWITCH':
    case 'OUTLET':
      return {
        color: colors.deviceOther,
        backgroundColor: colors.deviceOtherSoft,
        label: 'Power Outlet',
      };
    case 'GATEWAY':
      return {
        color: colors.textSecondary,
        backgroundColor: colors.surfaceSubtle,
        label: 'Gateway',
      };
    default:
      return {
        color: colors.deviceOther,
        backgroundColor: colors.deviceOtherSoft,
        label: 'Equipment',
      };
  }
}

export interface DeviceIconProps {
  type: DeviceType | string;
  size?: number;
  color?: string;
  variant?: 'icon-only' | 'badge';
  badgeSize?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export const DeviceIcon: React.FC<DeviceIconProps> = ({
  type,
  size = 18,
  color: customColor,
  variant = 'badge',
  badgeSize,
  style,
  testID,
}) => {
  const meta = getDeviceCategoryMeta(type);
  const strokeColor = customColor || meta.color;
  const normalized = (type || 'OTHER').toUpperCase().trim();

  const renderIcon = () => {
    switch (normalized) {
      case 'AIR_CONDITIONER':
      case 'HVAC':
      case 'AC':
        return <Wind size={size} color={strokeColor} strokeWidth={2} />;
      case 'LIGHT':
      case 'LAMP':
        return <Lightbulb size={size} color={strokeColor} strokeWidth={2} />;
      case 'CURTAIN':
      case 'SHADE':
      case 'BLINDS':
        return <Blinds size={size} color={strokeColor} strokeWidth={2} />;
      case 'DOOR_LOCK':
      case 'LOCK':
        return <DoorClosed size={size} color={strokeColor} strokeWidth={2} />;
      case 'TEMPERATURE_SENSOR':
      case 'TEMPERATURE':
      case 'THERMOSTAT':
        return <Thermometer size={size} color={strokeColor} strokeWidth={2} />;
      case 'GAS_SENSOR':
      case 'GAS':
      case 'SMOKE_SENSOR':
        return <Flame size={size} color={strokeColor} strokeWidth={2} />;
      case 'PRESENCE_SENSOR':
      case 'PRESENCE':
      case 'MOTION':
        return <UserCheck size={size} color={strokeColor} strokeWidth={2} />;
      case 'HEATING':
        return <Flame size={size} color={strokeColor} strokeWidth={2} />;
      case 'FAN':
        return <Fan size={size} color={strokeColor} strokeWidth={2} />;
      case 'ENERGY_METER':
      case 'ENERGY':
        return <Zap size={size} color={strokeColor} strokeWidth={2} />;
      case 'VALVE':
        return <Droplets size={size} color={strokeColor} strokeWidth={2} />;
      case 'SWITCH':
      case 'OUTLET':
        return <Power size={size} color={strokeColor} strokeWidth={2} />;
      case 'GATEWAY':
        return <Radio size={size} color={strokeColor} strokeWidth={2} />;
      default:
        return <Cpu size={size} color={strokeColor} strokeWidth={2} />;
    }
  };

  if (variant === 'icon-only') {
    return (
      <View
        testID={testID || `device-icon-${normalized.toLowerCase()}`}
        style={[styles.iconWrapper, style]}
      >
        {renderIcon()}
      </View>
    );
  }

  const containerSize = badgeSize || Math.max(size + 14, 32);

  return (
    <View
      testID={testID || `device-icon-badge-${normalized.toLowerCase()}`}
      style={[
        styles.badgeContainer,
        {
          width: containerSize,
          height: containerSize,
          borderRadius: Math.round(containerSize / 2),
          backgroundColor: meta.backgroundColor,
        },
        style,
      ]}
    >
      {renderIcon()}
    </View>
  );
};

const styles = StyleSheet.create({
  iconWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
