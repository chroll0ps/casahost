/**
 * CASAHOST Owner Mobile — Dynamic Heating Device Details
 * 
 * Purpose-built screen for Underfloor / Radiator Heating:
 * - Power Toggle
 * - Target Temperature Stepper / Dial
 * - Diagnostics
 */

import React from 'react';
import { StyleSheet, ScrollView } from 'react-native';
import { OwnerDeviceDto } from '../../../types/device';
import { applyOptimisticDeviceCapabilities, NormalizedDeviceCapabilities } from '../../../utils/device-capabilities';
import { CasaDeviceHero } from '../../../components/devices/CasaDeviceHero';
import { CasaTemperatureControl } from '../../../components/devices/CasaTemperatureControl';
import { CasaTelemetryCard } from '../../../components/devices/CasaTelemetryCard';
import { CasaDeviceFreshness } from '../../../components/devices/CasaDeviceFreshness';
import { useDeviceCommand } from '../../../hooks/useDeviceCommand';

export interface HeatingDeviceDetailsProps {
  device: OwnerDeviceDto;
  caps: NormalizedDeviceCapabilities;
  propertyName?: string;
  dataUpdatedAt?: number | null;
}

export const HeatingDeviceDetails: React.FC<HeatingDeviceDetailsProps> = ({
  device,
  caps,
  propertyName,
  dataUpdatedAt,
}) => {
  const {
    executeCommand,
    executeDebouncedTemperature,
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

  const handleTemperatureChange = (newTemp: number) => {
    executeDebouncedTemperature(newTemp, device.statePayload);
  };

  const handleTemperatureGestureEnd = (newTemp: number) => {
    executeCommand('SET_TEMPERATURE', { temperature: newTemp }, device.statePayload);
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

      {displayCaps.hasTemperature && (
        <CasaTemperatureControl
          temperature={displayCaps.targetTemperature}
          range={displayCaps.temperatureRange}
          onChange={handleTemperatureChange}
          onGestureEnd={handleTemperatureGestureEnd}
          disabled={!displayCaps.isAvailable}
          isUpdating={isUpdating && updatingCapability === 'SET_TEMPERATURE'}
          variant="hero"
          modeLabel="Heating"
          style={styles.sectionCard}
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
  sectionCard: {
    marginBottom: 16,
  },
});
