/**
 * CASAHOST Owner Mobile — Device Inline Control Renderer
 * 
 * Dynamically renders the single active compact inline control for a row in All Devices.
 * Strictly maintains compact row geometry without layout shifts.
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { QuickControlType } from '../../utils/quick-controls-registry';
import { NormalizedDeviceCapabilities } from '../../utils/device-capabilities';
import { OwnerDeviceDto } from '../../types/device';
import { CasaDeviceToggle } from './CasaDeviceToggle';
import { CasaTemperatureControl } from './CasaTemperatureControl';
import { CasaCapabilitySelect } from './CasaCapabilitySelect';
import { CasaRangeControl } from './CasaRangeControl';
import { CasaCurtainControl } from './CasaCurtainControl';
import { CasaDoorLockControl } from './CasaDoorLockControl';
import { typography } from '../../design-system/tokens/typography';

export interface DeviceInlineControlRendererProps {
  device: OwnerDeviceDto;
  caps: NormalizedDeviceCapabilities;
  selectedType: QuickControlType;
  onPowerToggle: (turnOn: boolean) => void;
  onTemperatureChange: (temp: number) => void;
  onModeSelect: (mode: string) => void;
  onFanSelect: (fan: string) => void;
  onBrightnessChange: (brightness: number) => void;
  onCurtainOpen: () => void;
  onCurtainClose: () => void;
  onCurtainPositionChange: (pos: number) => void;
  onLock: () => void;
  onUnlock: () => void;
  isUpdating: boolean;
  updatingCapability: string | null;
}

export const DeviceInlineControlRenderer: React.FC<DeviceInlineControlRendererProps> = ({
  device,
  caps,
  selectedType,
  onPowerToggle,
  onTemperatureChange,
  onModeSelect,
  onFanSelect,
  onBrightnessChange,
  onCurtainOpen,
  onCurtainClose,
  onCurtainPositionChange,
  onLock,
  onUnlock,
  isUpdating,
  updatingCapability,
}) => {
  const isAvailable = caps.isAvailable;

  switch (selectedType) {
    case 'power':
      return (
        <CasaDeviceToggle
          value={caps.isOn}
          onValueChange={onPowerToggle}
          size="sm"
          disabled={!isAvailable}
          isUpdating={isUpdating && (updatingCapability === 'TURN_ON' || updatingCapability === 'TURN_OFF')}
        />
      );

    case 'temperature':
      return (
        <CasaTemperatureControl
          temperature={caps.targetTemperature}
          range={caps.temperatureRange}
          onChange={onTemperatureChange}
          disabled={!isAvailable}
          isUpdating={isUpdating && updatingCapability === 'SET_TEMPERATURE'}
          variant="compact"
        />
      );

    case 'mode':
      return (
        <CasaCapabilitySelect
          label="Mode"
          selectedValue={caps.currentMode}
          options={caps.allowedModes}
          onSelect={onModeSelect}
          disabled={!isAvailable}
          isUpdating={isUpdating && updatingCapability === 'SET_MODE'}
          variant="compact"
        />
      );

    case 'fan':
      return (
        <CasaCapabilitySelect
          label="Fan"
          selectedValue={caps.currentFanSpeed}
          options={caps.allowedFanSpeeds}
          onSelect={onFanSelect}
          disabled={!isAvailable}
          isUpdating={isUpdating && updatingCapability === 'SET_FAN_SPEED'}
          variant="compact"
        />
      );

    case 'brightness':
      return (
        <CasaRangeControl
          label="Brightness"
          value={caps.currentBrightness}
          range={caps.brightnessRange}
          onChange={onBrightnessChange}
          disabled={!isAvailable}
          isUpdating={isUpdating && updatingCapability === 'SET_BRIGHTNESS'}
          variant="compact"
        />
      );

    case 'curtain_open_close':
      return (
        <CasaCurtainControl
          isOpen={caps.currentPosition !== null ? caps.currentPosition > 0 : null}
          onOpen={onCurtainOpen}
          onClose={onCurtainClose}
          disabled={!isAvailable}
          isUpdating={isUpdating && (updatingCapability === 'OPEN' || updatingCapability === 'CLOSE')}
          variant="compact"
        />
      );

    case 'curtain_position':
      return (
        <CasaRangeControl
          label="Position"
          value={caps.currentPosition}
          range={caps.positionRange}
          onChange={onCurtainPositionChange}
          disabled={!isAvailable}
          isUpdating={isUpdating && updatingCapability === 'SET_POSITION'}
          variant="compact"
          icon="curtain"
        />
      );

    case 'lock_unlock':
      return (
        <CasaDoorLockControl
          isLocked={caps.isLocked}
          onLock={onLock}
          onUnlock={onUnlock}
          disabled={!isAvailable}
          isUpdating={isUpdating && (updatingCapability === 'LOCK' || updatingCapability === 'UNLOCK')}
          variant="compact"
        />
      );

    case 'readonly':
    default:
      return (
        <View style={styles.readonlyPill}>
          <Text style={styles.readonlyText} numberOfLines={1}>
            {caps.stateSummary || 'Active'}
          </Text>
        </View>
      );
  }
};

const styles = StyleSheet.create({
  readonlyPill: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
  },
  readonlyText: {
    fontSize: 11,
    fontFamily: typography.fontFamily.medium,
    color: '#717784',
  },
});
