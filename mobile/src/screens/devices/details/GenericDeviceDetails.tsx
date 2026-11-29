/**
 * CASAHOST Owner Mobile — Dynamic Generic Device Details
 * 
 * Purpose-built screen for general IoT equipment, relays, appliances, etc.
 */

import React from 'react';
import { StyleSheet, ScrollView } from 'react-native';
import { OwnerDeviceDto } from '../../../types/device';
import { NormalizedDeviceCapabilities } from '../../../utils/device-capabilities';
import { CasaDeviceHero } from '../../../components/devices/CasaDeviceHero';
import { CasaTelemetryCard } from '../../../components/devices/CasaTelemetryCard';
import { CasaDeviceFreshness } from '../../../components/devices/CasaDeviceFreshness';
import { useDeviceCommand } from '../../../hooks/useDeviceCommand';

export interface GenericDeviceDetailsProps {
  device: OwnerDeviceDto;
  caps: NormalizedDeviceCapabilities;
  propertyName?: string;
  dataUpdatedAt?: number | null;
}

export const GenericDeviceDetails: React.FC<GenericDeviceDetailsProps> = ({
  device,
  caps,
  propertyName,
  dataUpdatedAt,
}) => {
  const {
    executeCommand,
    isUpdating,
    updatingCapability,
  } = useDeviceCommand({
    deviceId: device.id,
    roomId: device.roomId,
    propertyId: device.propertyId,
    deviceName: device.displayName,
  });

  const handlePowerToggle = (turnOn: boolean) => {
    executeCommand(turnOn ? 'TURN_ON' : 'TURN_OFF', undefined, device.statePayload);
  };

  return (
    <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
      <CasaDeviceHero
        device={device}
        caps={caps}
        propertyName={propertyName}
        onPowerToggle={caps.hasPower ? handlePowerToggle : undefined}
        isUpdatingPower={isUpdating && (updatingCapability === 'TURN_ON' || updatingCapability === 'TURN_OFF')}
      />

      <CasaDeviceFreshness
        updatedAt={device.updatedAt}
        dataUpdatedAt={dataUpdatedAt}
        style={styles.freshnessContainer}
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
