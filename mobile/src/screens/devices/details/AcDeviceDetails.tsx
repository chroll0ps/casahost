/**
 * CASAHOST Owner Mobile — Dynamic AC & HVAC Device Details
 * 
 * Purpose-built screen for Air Conditioners and Climate systems:
 * - Direct V10 temperature dial (min 16°C, max 30°C, step 1°C)
 * - Allowed modes: COOL, HEAT, AUTO, FAN (Zero "Dry")
 * - Allowed fan speeds: AUTO, LOW, MEDIUM, HIGH (Zero "Turbo")
 * - Live ambient & setpoint comparison
 */

import React from 'react';
import { StyleSheet, ScrollView } from 'react-native';
import { OwnerDeviceDto } from '../../../types/device';
import { applyOptimisticDeviceCapabilities, NormalizedDeviceCapabilities } from '../../../utils/device-capabilities';
import { CasaDeviceHero } from '../../../components/devices/CasaDeviceHero';
import { CasaTemperatureControl } from '../../../components/devices/CasaTemperatureControl';
import { CasaCapabilitySelect } from '../../../components/devices/CasaCapabilitySelect';
import { CasaTelemetryCard } from '../../../components/devices/CasaTelemetryCard';
import { CasaDeviceFreshness } from '../../../components/devices/CasaDeviceFreshness';
import { useDeviceCommand } from '../../../hooks/useDeviceCommand';

export interface AcDeviceDetailsProps {
  device: OwnerDeviceDto;
  caps: NormalizedDeviceCapabilities;
  propertyName?: string;
  dataUpdatedAt?: number | null;
}

export const AcDeviceDetails: React.FC<AcDeviceDetailsProps> = ({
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

  const handleModeSelect = (mode: string) => {
    executeCommand('SET_MODE', { mode }, device.statePayload);
  };

  const handleFanSelect = (speed: string) => {
    executeCommand('SET_FAN_SPEED', { fanSpeed: speed }, device.statePayload);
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
          modeLabel={displayCaps.currentMode || 'Cool'}
          style={styles.sectionCard}
        />
      )}

      {displayCaps.hasMode && displayCaps.allowedModes.length > 0 && (
        <CasaCapabilitySelect
          label="Operational Mode"
          selectedValue={displayCaps.currentMode}
          options={displayCaps.allowedModes}
          onSelect={handleModeSelect}
          disabled={!displayCaps.isAvailable}
          isUpdating={isUpdating && updatingCapability === 'SET_MODE'}
          variant="segmented"
        />
      )}

      {displayCaps.hasFanSpeed && displayCaps.allowedFanSpeeds.length > 0 && (
        <CasaCapabilitySelect
          label="Fan Speed"
          selectedValue={displayCaps.currentFanSpeed}
          options={displayCaps.allowedFanSpeeds}
          onSelect={handleFanSelect}
          disabled={!displayCaps.isAvailable}
          isUpdating={isUpdating && updatingCapability === 'SET_FAN_SPEED'}
          variant="segmented"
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
