/**
 * CASAHOST Owner Mobile — Dynamic Door Lock Device Details
 * 
 * Purpose-built screen for Smart Locks:
 * - Direct LOCK and UNLOCK execution
 * - Authoritative lock status feedback
 * - Battery & connection diagnostics
 */

import React from 'react';
import { StyleSheet, ScrollView } from 'react-native';
import { OwnerDeviceDto } from '../../../types/device';
import { applyOptimisticDeviceCapabilities, NormalizedDeviceCapabilities } from '../../../utils/device-capabilities';
import { CasaDeviceHero } from '../../../components/devices/CasaDeviceHero';
import { CasaDoorLockControl } from '../../../components/devices/CasaDoorLockControl';
import { CasaTelemetryCard } from '../../../components/devices/CasaTelemetryCard';
import { CasaDeviceFreshness } from '../../../components/devices/CasaDeviceFreshness';
import { useDeviceCommand } from '../../../hooks/useDeviceCommand';

export interface DoorLockDeviceDetailsProps {
  device: OwnerDeviceDto;
  caps: NormalizedDeviceCapabilities;
  propertyName?: string;
  dataUpdatedAt?: number | null;
}

export const DoorLockDeviceDetails: React.FC<DoorLockDeviceDetailsProps> = ({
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

  const handleLock = () => {
    executeCommand('LOCK', undefined, device.statePayload);
  };

  const handleUnlock = () => {
    executeCommand('UNLOCK', undefined, device.statePayload);
  };

  return (
    <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
      <CasaDeviceHero
        device={device}
        caps={displayCaps}
        propertyName={propertyName}
        onLockToggle={(lock) => (lock ? handleLock() : handleUnlock())}
        isUpdatingLock={isUpdating && (updatingCapability === 'LOCK' || updatingCapability === 'UNLOCK')}
      />

      <CasaDeviceFreshness
        updatedAt={device.updatedAt}
        dataUpdatedAt={dataUpdatedAt}
        style={styles.freshnessContainer}
      />

      <CasaDoorLockControl
        isLocked={displayCaps.isLocked}
        onLock={handleLock}
        onUnlock={handleUnlock}
        disabled={!displayCaps.isAvailable}
        isUpdating={isUpdating && (updatingCapability === 'LOCK' || updatingCapability === 'UNLOCK')}
        variant="hero"
      />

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
