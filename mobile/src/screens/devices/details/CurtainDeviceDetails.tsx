/**
 * CASAHOST Owner Mobile — Dynamic Curtain Device Details
 * 
 * Purpose-built screen for Motorized Curtains & Blinds:
 * - Direct OPEN and CLOSE actions (ZERO STOP button)
 * - SET_POSITION (0-100%) stepped controls
 */

import React from 'react';
import { StyleSheet, ScrollView } from 'react-native';
import { OwnerDeviceDto } from '../../../types/device';
import { applyOptimisticDeviceCapabilities, NormalizedDeviceCapabilities } from '../../../utils/device-capabilities';
import { CasaDeviceHero } from '../../../components/devices/CasaDeviceHero';
import { CasaCurtainControl } from '../../../components/devices/CasaCurtainControl';
import { CasaRangeControl } from '../../../components/devices/CasaRangeControl';
import { CasaTelemetryCard } from '../../../components/devices/CasaTelemetryCard';
import { CasaDeviceFreshness } from '../../../components/devices/CasaDeviceFreshness';
import { useDeviceCommand } from '../../../hooks/useDeviceCommand';

export interface CurtainDeviceDetailsProps {
  device: OwnerDeviceDto;
  caps: NormalizedDeviceCapabilities;
  propertyName?: string;
  dataUpdatedAt?: number | null;
}

export const CurtainDeviceDetails: React.FC<CurtainDeviceDetailsProps> = ({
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

  const handleOpen = () => {
    executeCommand('OPEN', undefined, device.statePayload);
  };

  const handleClose = () => {
    executeCommand('CLOSE', undefined, device.statePayload);
  };

  const handleSetPosition = (position: number) => {
    executeCommand('SET_POSITION', { position }, device.statePayload);
  };

  return (
    <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
      <CasaDeviceHero
        device={device}
        caps={displayCaps}
        propertyName={propertyName}
      />

      <CasaDeviceFreshness
        updatedAt={device.updatedAt}
        dataUpdatedAt={dataUpdatedAt}
        style={styles.freshnessContainer}
      />

      <CasaCurtainControl
        isOpen={displayCaps.currentPosition !== null ? displayCaps.currentPosition > 0 : null}
        currentPosition={displayCaps.currentPosition}
        onOpen={handleOpen}
        onClose={handleClose}
        disabled={!caps.isAvailable}
        isUpdating={isUpdating && (updatingCapability === 'OPEN' || updatingCapability === 'CLOSE' || updatingCapability === 'SET_POSITION')}
        variant="hero"
      />

      {displayCaps.hasCurtainPosition && (
        <CasaRangeControl
          label="Position"
          value={displayCaps.currentPosition}
          range={displayCaps.positionRange}
          onChange={handleSetPosition}
          disabled={!displayCaps.isAvailable}
          isUpdating={isUpdating && updatingCapability === 'SET_POSITION'}
          variant="hero"
          icon="curtain"
          presets={[0, 25, 50, 75, 100]}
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
