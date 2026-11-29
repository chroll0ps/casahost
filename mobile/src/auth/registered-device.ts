/**
 * CASAHOST Owner Mobile — Registered Device Identity
 * 
 * Manages the stable, local device fingerprint used for device enrollment.
 * 
 * NOTE (Senior Addendum):
 * registered_device_id = stable local device/installation fingerprint.
 * trusted_device_id = canonical backend database identifier from OwnerActivationResponse.
 * They represent different concepts and are stored separately.
 */

import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';
import { secureStorage } from '../storage/secure-storage';
import { DeviceType } from './types';

/**
 * Retrieves the stable registered device ID from SecureStore, or initializes
 * a new random UUID if this is the first install launch.
 */
export async function getOrCreateRegisteredDeviceId(): Promise<string> {
  const existing = await secureStorage.getItem('registered_device_id');
  if (existing && existing.trim().length > 0) {
    return existing;
  }

  // Generate stable UUID for this installation
  const newDeviceId = `dev_${Crypto.randomUUID().replace(/-/g, '')}`;
  await secureStorage.setItem('registered_device_id', newDeviceId);
  return newDeviceId;
}

/**
 * Derives legitimate device metadata for enrollment.
 */
export function getDeviceEnrollmentMetadata(): { deviceName: string; deviceType: DeviceType } {
  const deviceName = Platform.select({
    ios: 'Apple iPhone Owner App',
    android: 'Android Owner App',
    default: 'Mobile Owner App',
  });

  return {
    deviceName,
    deviceType: 'PHONE',
  };
}

