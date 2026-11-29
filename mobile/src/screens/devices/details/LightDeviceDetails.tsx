/**
 * CASAHOST Owner Mobile — Dynamic Light Device Details
 * 
 * Purpose-built screen for Smart Lighting & Dimmers:
 * - Direct Power Toggle
 * - Stepped Brightness Control (0-100%)
 * - Diagnostics & Last updated metadata
 */

import React from 'react';
import { StyleSheet, ScrollView } from 'react-native';
import { OwnerDeviceDto } from '../../../types/device';
import { applyOptimisticDeviceCapabilities, NormalizedDeviceCapabilities } from '../../../utils/device-capabilities';
import { CasaDeviceHero } from '../../../components/devices/CasaDeviceHero';
import { CasaRangeControl } from '../../../components/devices/CasaRangeControl';
import { CasaTelemetryCard } from '../../../components/devices/CasaTelemetryCard';
import { CasaDeviceFreshness } from '../../../components/devices/CasaDeviceFreshness';
import { useDeviceCommand } from '../../../hooks/useDeviceCommand';

export interface LightDeviceDetailsProps {
  device: OwnerDeviceDto;
  caps: NormalizedDeviceCapabilities;
  propertyName?: string;
  dataUpdatedAt?: number | null;
}

export const LightDeviceDetails: React.FC<LightDeviceDetailsProps> = ({
  device,
  caps,
  propertyName,
  dataUpdatedAt,
}) => {
  const {
    executeCommand,
    isUpdating,
    updatingCapability,
    optimisticCommands,
  } = useDeviceCommand({
    deviceId: device.id,
    roomId: device.roomId,
    propertyId: device.propertyId,
    deviceName: device.displayName,
  });
  const displayCaps = applyOptimisticDeviceCapabilities(caps, optimisticCommands);

  const handlePowerToggle = (turnOn: boolean) => {
    executeCommand(turnOn ? 'TURN_ON' : 'TURN_OFF', undefined, device.statePayload);
  };

  const handleBrightnessChange = (brightness: number) => {
    executeCommand('SET_BRIGHTNESS', { brightness }, device.statePayload);
  };

  return (
    <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
      <CasaDeviceHero
        device={device}
        caps={displayCaps}
        propertyName={propertyName}
        onPowerToggle={displayCaps.hasPower ? handlePowerToggle : undefined}
        isUpdatingPower={isUpdating && (updatingCapability === 'TURN_ON' || updatingCapability === 'TURN_OFF')}
      />

      <CasaDeviceFreshness
        updatedAt={device.updatedAt}
        dataUpdatedAt={dataUpdatedAt}
        style={styles.freshnessContainer}
      />

      {displayCaps.hasBrightness && (
        <CasaRangeControl
          label="Brightness"
          value={displayCaps.currentBrightness}
          range={displayCaps.brightnessRange}
          onChange={handleBrightnessChange}
          disabled={!displayCaps.isAvailable}
          isUpdating={isUpdating && updatingCapability === 'SET_BRIGHTNESS'}
          variant="hero"
          icon="brightness"
          presets={[10, 25, 50, 75, 100]}
        />
      )}

      <CasaTelemetryCard device={device} dataUpdatedAt={dataUpdatedAt} />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scrollContent: {
    padding: 16,
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 40,
  },
  freshnessContainer: {
    marginBottom: 12,
    alignItems: 'center',
  },
});
