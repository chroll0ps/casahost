/**
 * CASAHOST Owner Mobile — Property Quick Controls
 * 
 * Strict M4-R3 contract adherence:
 * - NO fake aggregate buttons (All Lights, Lock All Doors, Close All Curtains)
 * - Pure per-device quick controls with real physical control
 * - Inline control switching for multi-capability devices (AC: Power, Temp, Mode, Fan)
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ViewStyle,
} from 'react-native';
import { OwnerDeviceDto } from '../../types/device';
import { applyOptimisticDeviceCapabilities, normalizeDeviceCapabilities } from '../../utils/device-capabilities';
import { useDeviceCommand } from '../../hooks/useDeviceCommand';
import {
  getDeviceQuickControls,
  QuickControlType,
} from '../../utils/quick-controls-registry';
import { DeviceIcon } from './DeviceIcon';
import { DeviceInlineControlRenderer } from './DeviceInlineControlRenderer';
import { DeviceQuickControlMenu } from './DeviceQuickControlMenu';
import { radii } from '../../design-system/tokens/radii';
import { typography } from '../../design-system/tokens/typography';

const PropertyQuickControlItem: React.FC<{
  device: OwnerDeviceDto;
  onSelect?: () => void;
}> = ({ device, onSelect }) => {
  const caps = normalizeDeviceCapabilities(device);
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
  });
  const displayCaps = applyOptimisticDeviceCapabilities(caps, optimisticCommands);

  const availableControls = getDeviceQuickControls(device, caps);
  const [activeControl, setActiveControl] = useState<QuickControlType>(
    availableControls[0]?.type || 'power'
  );

  return (
    <View style={styles.itemRow} testID={`quick-control-item-${device.id}`}>
      <TouchableOpacity
        style={styles.itemInfo}
        onPress={onSelect}
        activeOpacity={onSelect ? 0.7 : 1}
        disabled={!onSelect}
      >
        <DeviceIcon type={device.deviceType} size={18} />
        <View style={styles.itemTextContainer}>
          <Text style={styles.itemName} numberOfLines={1}>
            {device.displayName}
          </Text>
          <Text style={styles.itemSub} numberOfLines={1}>
            {device.roomName || 'Main Villa'}
          </Text>
        </View>
      </TouchableOpacity>

      <View style={styles.itemControls}>
        {availableControls.length > 1 && (
          <DeviceQuickControlMenu
            options={availableControls}
            selectedType={activeControl}
            onSelectType={setActiveControl}
            deviceName={device.displayName}
          />
        )}

        <DeviceInlineControlRenderer
          device={device}
          caps={displayCaps}
          selectedType={activeControl}
          onPowerToggle={(turnOn) =>
            executeCommand(turnOn ? 'TURN_ON' : 'TURN_OFF', undefined, device.statePayload)
          }
          onTemperatureChange={(temp) =>
            executeDebouncedTemperature(temp, device.statePayload)
          }
          onModeSelect={(mode) =>
            executeCommand('SET_MODE', { mode }, device.statePayload)
          }
          onFanSelect={(fanSpeed) =>
            executeCommand('SET_FAN_SPEED', { fanSpeed }, device.statePayload)
          }
          onBrightnessChange={(brightness) =>
            executeCommand('SET_BRIGHTNESS', { brightness }, device.statePayload)
          }
          onCurtainOpen={() =>
            executeCommand('OPEN', undefined, device.statePayload)
          }
          onCurtainClose={() =>
            executeCommand('CLOSE', undefined, device.statePayload)
          }
          onCurtainPositionChange={(position) =>
            executeCommand('SET_POSITION', { position }, device.statePayload)
          }
          onLock={() =>
            executeCommand('LOCK', undefined, device.statePayload)
          }
          onUnlock={() =>
            executeCommand('UNLOCK', undefined, device.statePayload)
          }
          isUpdating={isUpdating}
          updatingCapability={updatingCapability}
        />
      </View>
    </View>
  );
};

export interface PropertyQuickControlsProps {
  devices: OwnerDeviceDto[];
  onSelectDevice?: (device: OwnerDeviceDto) => void;
  style?: ViewStyle;
}

export const PropertyQuickControls: React.FC<PropertyQuickControlsProps> = ({
  devices,
  onSelectDevice,
  style,
}) => {
  // Only display controllable devices
  const controllableDevices = devices.filter((d) => d.canControl);

  if (controllableDevices.length === 0) {
    return null;
  }

  // Show up to 4 priority controllable devices for quick access
  const previewDevices = controllableDevices.slice(0, 4);

  return (
    <View style={[styles.container, style]}>
      <View style={styles.header}>
        <Text style={styles.title}>Property Quick Controls</Text>
        <Text style={styles.countText}>{controllableDevices.length} available</Text>
      </View>

      <View style={styles.list}>
        {previewDevices.map((device) => (
          <PropertyQuickControlItem
            key={device.id}
            device={device}
            onSelect={onSelectDevice ? () => onSelectDevice(device) : undefined}
          />
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FFFFFF',
    borderRadius: radii.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    marginBottom: 16,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  title: {
    fontSize: 16,
    fontFamily: typography.fontFamily.semiBold,
    color: '#17191D',
  },
  countText: {
    fontSize: 12,
    fontFamily: typography.fontFamily.medium,
    color: '#717784',
  },
  list: {
    gap: 8,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  itemInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    marginRight: 8,
  },
  itemTextContainer: {
    flex: 1,
  },
  itemName: {
    fontSize: 13,
    fontFamily: typography.fontFamily.semiBold,
    color: '#17191D',
  },
  itemSub: {
    fontSize: 11,
    fontFamily: typography.fontFamily.regular,
    color: '#717784',
  },
  itemControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
