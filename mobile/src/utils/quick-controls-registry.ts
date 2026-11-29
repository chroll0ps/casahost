/**
 * CASAHOST Owner Mobile — Centralized Quick Control Registry
 * 
 * Provides switchable quick control descriptors for All Devices rows.
 * Only returns capabilities legitimately supported by that specific device.
 * 
 * The selected quick control type is strictly PRESENTATION-ONLY local state
 * (never persisted to storage, backend, or database).
 */

import { OwnerDeviceDto } from '../types/device';
import { NormalizedDeviceCapabilities } from './device-capabilities';

export type QuickControlType =
  | 'power'
  | 'temperature'
  | 'mode'
  | 'fan'
  | 'brightness'
  | 'curtain_open_close'
  | 'curtain_position'
  | 'lock_unlock'
  | 'readonly';

export interface QuickControlOption {
  type: QuickControlType;
  label: string;
}

export function getDeviceQuickControls(
  device: OwnerDeviceDto,
  caps: NormalizedDeviceCapabilities
): QuickControlOption[] {
  const options: QuickControlOption[] = [];

  if (device.deviceType === 'AIR_CONDITIONER' || device.deviceType === 'HVAC') {
    if (caps.hasPower) options.push({ type: 'power', label: 'Power' });
    if (caps.hasTemperature) options.push({ type: 'temperature', label: 'Temperature' });
    if (caps.hasMode) options.push({ type: 'mode', label: 'Mode' });
    if (caps.hasFanSpeed) options.push({ type: 'fan', label: 'Fan Speed' });
  } else if (device.deviceType === 'LIGHT') {
    if (caps.hasPower) options.push({ type: 'power', label: 'Power' });
    if (caps.hasBrightness) options.push({ type: 'brightness', label: 'Brightness' });
  } else if (device.deviceType === 'CURTAIN') {
    if (caps.hasCurtainOpenClose) options.push({ type: 'curtain_open_close', label: 'Open / Close' });
    if (caps.hasCurtainPosition) options.push({ type: 'curtain_position', label: 'Position' });
  } else if (device.deviceType === 'DOOR_LOCK' || device.deviceType === 'LOCK') {
    if (caps.hasLockUnlock) options.push({ type: 'lock_unlock', label: 'Lock / Unlock' });
  } else if (device.deviceType === 'HEATING') {
    if (caps.hasPower) options.push({ type: 'power', label: 'Power' });
    if (caps.hasTemperature) options.push({ type: 'temperature', label: 'Temperature' });
  } else if (caps.isSensor) {
    options.push({ type: 'readonly', label: 'Reading' });
  } else {
    if (caps.hasPower) options.push({ type: 'power', label: 'Power' });
    else options.push({ type: 'readonly', label: 'Status' });
  }

  return options;
}

export function getDefaultQuickControl(
  device: OwnerDeviceDto,
  caps: NormalizedDeviceCapabilities
): QuickControlType {
  const options = getDeviceQuickControls(device, caps);
  if (options.length === 0) return 'readonly';

  // Specific defaults for premium ergonomic touch interaction:
  if (device.deviceType === 'AIR_CONDITIONER' || device.deviceType === 'HVAC') {
    // If temperature control is supported, default to temperature stepper
    if (caps.hasTemperature) return 'temperature';
    if (caps.hasPower) return 'power';
  }

  if (device.deviceType === 'LIGHT') {
    return 'power';
  }

  if (device.deviceType === 'CURTAIN') {
    if (caps.hasCurtainOpenClose) return 'curtain_open_close';
    if (caps.hasCurtainPosition) return 'curtain_position';
  }

  if (device.deviceType === 'DOOR_LOCK' || device.deviceType === 'LOCK') {
    return 'lock_unlock';
  }

  return options[0].type;
}
