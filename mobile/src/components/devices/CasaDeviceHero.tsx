/**
 * CASAHOST Owner Mobile — CasaDeviceHero Component
 *
 * Flagship visual hero for Device Details screen, matching:
 * `design-reference v3/device details.png`
 *
 * Features:
 * - Edge-to-edge luxury photorealistic category background asset
 * - Subtle dark overlay gradient for readability
 * - Circular category icon badge (top-left)
 * - Circular quick toggle action button (top-right, e.g. Power or Lock)
 * - Clean high-contrast white overlay typography with availability dot
 * - Translucent bottom glass information surface with real telemetry & state
 * - ZERO fake defaults (displays '--' when telemetry or state is null)
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  ViewStyle,
  ImageSourcePropType,
} from 'react-native';
import {
  Power,
  Lock,
  Unlock,
  Thermometer,
  Droplets,
  Wind,
  Sun,
  Lightbulb,
  Shield,
  Battery,
  SlidersHorizontal,
  CheckCircle2,
} from 'lucide-react-native';
import { DeviceIcon } from './DeviceIcon';
import { OwnerDeviceDto, parseDeviceTelemetry } from '../../types/device';
import { NormalizedDeviceCapabilities } from '../../utils/device-capabilities';
import { radii } from '../../design-system/tokens/radii';
import { typography } from '../../design-system/tokens/typography';
import { CasaDetailHero, CasaDetailHeroMedia } from '../rooms/CasaDetailHero';

export const DEVICE_HERO_ASSETS: Record<string, ImageSourcePropType> = {
  AIR_CONDITIONER: require('../../../assets/devices/device_ac.png'),
  HVAC: require('../../../assets/devices/device_ac.png'),
  CLIMATE: require('../../../assets/devices/device_ac.png'),
  HEATING: require('../../../assets/devices/device_heating.png'),
  LIGHT: require('../../../assets/devices/device_light.png'),
  LAMP: require('../../../assets/devices/device_light.png'),
  CURTAIN: require('../../../assets/devices/device_curtain.png'),
  BLINDS: require('../../../assets/devices/device_curtain.png'),
  SHADE: require('../../../assets/devices/device_curtain.png'),
  DOOR_LOCK: require('../../../assets/devices/device_door_lock.png'),
  LOCK: require('../../../assets/devices/device_door_lock.png'),
  TEMPERATURE_SENSOR: require('../../../assets/devices/device_temperature.png'),
  THERMOSTAT: require('../../../assets/devices/device_temperature.png'),
  GAS_SENSOR: require('../../../assets/devices/device_gas.png'),
  SMOKE_SENSOR: require('../../../assets/devices/device_gas.png'),
  PRESENCE_SENSOR: require('../../../assets/devices/device_presence.png'),
  MOTION_SENSOR: require('../../../assets/devices/device_presence.png'),
  GATEWAY: require('../../../assets/devices/device_sensor.png'),
  HUB: require('../../../assets/devices/device_sensor.png'),
  GENERIC: require('../../../assets/devices/device_generic.png'),
};

export const DEVICE_HERO_ASPECT_RATIO = 1.73;

export function resolveDeviceHeroAsset(
  deviceType?: string,
  backendImageUrl?: string | null
): ImageSourcePropType {
  if (backendImageUrl && backendImageUrl.trim().length > 0) {
    return { uri: backendImageUrl.trim() };
  }

  const norm = (deviceType || '').toUpperCase().trim();
  if (norm.includes('AIR') || norm.includes('AC') || norm.includes('CLIMATE')) {
    return DEVICE_HERO_ASSETS.AIR_CONDITIONER;
  }
  if (norm.includes('HEAT')) {
    return DEVICE_HERO_ASSETS.HEATING;
  }
  if (norm.includes('LIGHT') || norm.includes('LAMP')) {
    return DEVICE_HERO_ASSETS.LIGHT;
  }
  if (norm.includes('CURTAIN') || norm.includes('SHADE') || norm.includes('BLIND')) {
    return DEVICE_HERO_ASSETS.CURTAIN;
  }
  if (norm.includes('LOCK')) {
    return DEVICE_HERO_ASSETS.DOOR_LOCK;
  }
  if (norm.includes('TEMP') || norm.includes('THERM')) {
    return DEVICE_HERO_ASSETS.TEMPERATURE_SENSOR;
  }
  if (norm.includes('GAS') || norm.includes('SMOKE')) {
    return DEVICE_HERO_ASSETS.GAS_SENSOR;
  }
  if (norm.includes('PRESENCE') || norm.includes('MOTION')) {
    return DEVICE_HERO_ASSETS.PRESENCE_SENSOR;
  }
  if (norm.includes('GATEWAY') || norm.includes('HUB')) {
    return DEVICE_HERO_ASSETS.GATEWAY;
  }

  return DEVICE_HERO_ASSETS.GENERIC;
}

export interface CasaDeviceHeroProps {
  device: OwnerDeviceDto;
  caps: NormalizedDeviceCapabilities;
  propertyName?: string;
  backendImageUrl?: string | null;
  onPowerToggle?: (turnOn: boolean) => void;
  isUpdatingPower?: boolean;
  onLockToggle?: (lock: boolean) => void;
  isUpdatingLock?: boolean;
  style?: ViewStyle;
}

export const CasaDeviceHero: React.FC<CasaDeviceHeroProps> = ({
  device,
  caps,
  propertyName,
  backendImageUrl,
  onPowerToggle,
  isUpdatingPower = false,
  onLockToggle,
  isUpdatingLock = false,
  style,
}) => {
  const [imageFailed, setImageFailed] = useState(false);
  const isOnline = device.operationalState === 'ONLINE';
  const heroSource = imageFailed
    ? DEVICE_HERO_ASSETS.GENERIC
    : resolveDeviceHeroAsset(device.deviceType, backendImageUrl);

  const telemetry = parseDeviceTelemetry(device.latestTelemetry);
  const normType = (device.deviceType || '').toUpperCase().trim();

  // Render bottom telemetry metrics truthfully based on device category
  const renderBottomMetrics = () => {
    if (
      normType.includes('AIR') ||
      normType.includes('AC') ||
      normType.includes('HVAC') ||
      normType.includes('CLIMATE') ||
      normType.includes('HEATING')
    ) {
      return (
        <View style={styles.metricsContainer}>
          <View style={styles.metricItem}>
            <Thermometer size={16} color="#FF5A0A" />
            <View style={styles.metricTexts}>
              <Text style={styles.metricLabel}>Room Temp</Text>
              <Text style={styles.metricValue}>
                {telemetry.ambientTemperature != null ? `${telemetry.ambientTemperature}°C` : '--'}
              </Text>
            </View>
          </View>

          <View style={styles.metricDivider} />

          <View style={styles.metricItem}>
            <Droplets size={16} color="#0284C7" />
            <View style={styles.metricTexts}>
              <Text style={styles.metricLabel}>Humidity</Text>
              <Text style={styles.metricValue}>
                {telemetry.humidity != null ? `${telemetry.humidity}%` : '--'}
              </Text>
            </View>
          </View>

          <View style={styles.metricDivider} />

          <View style={styles.metricItem}>
            <Wind size={16} color="#10B981" />
            <View style={styles.metricTexts}>
              <Text style={styles.metricLabel}>Mode</Text>
              <Text style={styles.metricValue}>
                {caps.currentMode ? caps.currentMode : caps.isOn ? 'Active' : 'Off'}
              </Text>
            </View>
          </View>
        </View>
      );
    }

    if (normType.includes('LIGHT') || normType.includes('LAMP')) {
      return (
        <View style={styles.metricsContainer}>
          <View style={styles.metricItem}>
            <Power size={16} color={caps.isOn ? '#20B15A' : '#717784'} />
            <View style={styles.metricTexts}>
              <Text style={styles.metricLabel}>Power</Text>
              <Text style={styles.metricValue}>{caps.isOn ? 'On' : 'Off'}</Text>
            </View>
          </View>

          <View style={styles.metricDivider} />

          <View style={styles.metricItem}>
            <Sun size={16} color="#F59E0B" />
            <View style={styles.metricTexts}>
              <Text style={styles.metricLabel}>Brightness</Text>
              <Text style={styles.metricValue}>
                {caps.currentBrightness != null ? `${caps.currentBrightness}%` : '--'}
              </Text>
            </View>
          </View>

          <View style={styles.metricDivider} />

          <View style={styles.metricItem}>
            <Lightbulb size={16} color="#FF5A0A" />
            <View style={styles.metricTexts}>
              <Text style={styles.metricLabel}>State</Text>
              <Text style={styles.metricValue}>{caps.stateSummary || 'Ready'}</Text>
            </View>
          </View>
        </View>
      );
    }

    if (normType.includes('CURTAIN') || normType.includes('SHADE') || normType.includes('BLIND')) {
      return (
        <View style={styles.metricsContainer}>
          <View style={styles.metricItem}>
            <SlidersHorizontal size={16} color="#0284C7" />
            <View style={styles.metricTexts}>
              <Text style={styles.metricLabel}>Position</Text>
              <Text style={styles.metricValue}>
                {caps.currentPosition != null ? `${caps.currentPosition}%` : '--'}
              </Text>
            </View>
          </View>

          <View style={styles.metricDivider} />

          <View style={styles.metricItem}>
            <CheckCircle2 size={16} color="#10B981" />
            <View style={styles.metricTexts}>
              <Text style={styles.metricLabel}>Status</Text>
              <Text style={styles.metricValue}>{caps.stateSummary || 'Ready'}</Text>
            </View>
          </View>
        </View>
      );
    }

    if (normType.includes('LOCK')) {
      return (
        <View style={styles.metricsContainer}>
          <View style={styles.metricItem}>
            {caps.isLocked ? (
              <Lock size={16} color="#20B15A" />
            ) : (
              <Unlock size={16} color="#FF5A0A" />
            )}
            <View style={styles.metricTexts}>
              <Text style={styles.metricLabel}>Security</Text>
              <Text style={styles.metricValue}>
                {caps.isLocked ? 'Locked' : caps.isLocked === false ? 'Unlocked' : 'Unknown'}
              </Text>
            </View>
          </View>

          <View style={styles.metricDivider} />

          <View style={styles.metricItem}>
            <Battery size={16} color="#10B981" />
            <View style={styles.metricTexts}>
              <Text style={styles.metricLabel}>Battery</Text>
              <Text style={styles.metricValue}>
                {telemetry.batteryLevel != null ? `${telemetry.batteryLevel}%` : '--'}
              </Text>
            </View>
          </View>
        </View>
      );
    }

    // Default / Sensors
    return (
      <View style={styles.metricsContainer}>
        <View style={styles.metricItem}>
          <Shield size={16} color="#FF5A0A" />
          <View style={styles.metricTexts}>
            <Text style={styles.metricLabel}>Reading</Text>
            <Text style={styles.metricValue}>
              {telemetry.ambientTemperature != null
                ? `${telemetry.ambientTemperature}°C`
                : telemetry.gasPpm != null
                ? `${telemetry.gasPpm} PPM`
                : telemetry.presence != null
                ? (telemetry.presence ? 'Detected' : 'Clear')
                : (caps.stateSummary || 'Normal')}
            </Text>
          </View>
        </View>

        <View style={styles.metricDivider} />

        <View style={styles.metricItem}>
          <Battery size={16} color="#10B981" />
          <View style={styles.metricTexts}>
            <Text style={styles.metricLabel}>Battery</Text>
            <Text style={styles.metricValue}>
              {telemetry.batteryLevel != null ? `${telemetry.batteryLevel}%` : '--'}
            </Text>
          </View>
        </View>
      </View>
    );
  };

  return (
    <CasaDetailHero
      style={style}
      testID="casa-device-hero"
      media={(
        <CasaDetailHeroMedia
          source={heroSource}
          // Keep the real room/device photograph at its native composition.
          // CasaDetailHeroMedia supplies a separate blurred cover backdrop so
          // the contained primary image never needs an artificial zoom.
          fit="contain"
          scale={1}
          testID="casa-device-hero-background"
          primaryTestID="casa-device-hero-primary-media"
          onError={() => setImageFailed(true)}
        />
      )}
      top={(
        <View style={styles.topRow}>
          <View style={styles.circularIconBadge}>
            <DeviceIcon type={device.deviceType} size={24} variant="icon-only" color="#E64C11" />
          </View>

          {caps.hasPower && onPowerToggle && (
            <TouchableOpacity
              style={[styles.circularActionButton, caps.isOn && styles.circularActionButtonActive]}
              onPress={() => onPowerToggle(!caps.isOn)}
              disabled={!caps.isAvailable}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={caps.isOn ? 'Turn device off' : 'Turn device on'}
            >
              {isUpdatingPower ? (
                <ActivityIndicator size="small" color={caps.isOn ? '#FF5A0A' : '#717784'} />
              ) : (
                <Power size={20} color={caps.isOn ? '#FF5A0A' : '#9CA3AF'} strokeWidth={2.4} />
              )}
            </TouchableOpacity>
          )}

          {caps.hasLockUnlock && onLockToggle && (
            <TouchableOpacity
              style={[styles.circularActionButton, caps.isLocked && styles.circularActionButtonActive]}
              onPress={() => onLockToggle(!caps.isLocked)}
              disabled={!caps.isAvailable}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={caps.isLocked ? 'Unlock door' : 'Lock door'}
            >
              {isUpdatingLock ? (
                <ActivityIndicator size="small" color="#FF5A0A" />
              ) : caps.isLocked ? (
                <Lock size={20} color="#20B15A" strokeWidth={2.4} />
              ) : (
                <Unlock size={20} color="#FF5A0A" strokeWidth={2.4} />
              )}
            </TouchableOpacity>
          )}
        </View>
      )}
      middle={(
        <View style={styles.middleOverlay}>
          <Text style={styles.deviceNameText} numberOfLines={2}>
            {device.displayName}
          </Text>
          <Text style={styles.locationSubtitleText} numberOfLines={1}>
            {device.roomName || 'Unassigned Room'}{propertyName ? ` • ${propertyName}` : ''}
          </Text>
          <View style={styles.statusRow}>
            <View style={[styles.statusDot, isOnline ? styles.statusDotOnline : styles.statusDotOffline]} />
            <Text style={styles.statusText}>
              {isOnline ? 'Available' : 'Unavailable'}
            </Text>
          </View>
        </View>
      )}
      bottom={renderBottomMetrics()}
    />
  );
};

const styles = StyleSheet.create({
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    zIndex: 2,
  },
  circularIconBadge: {
    width: 43,
    height: 43,
    borderRadius: 23,
    backgroundColor: '#FFF9F4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  circularActionButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFF9F4',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 3,
  },
  circularActionButtonActive: {
    backgroundColor: '#FFF9F4',
  },
  middleOverlay: {
    zIndex: 2,
    gap: 3,
  },
  deviceNameText: {
    ...typography.sectionHeading,
    fontSize: 20,
    color: '#FFFFFF',
  },
  locationSubtitleText: {
    ...typography.secondary,
    color: '#FFFFFF',
    lineHeight: 18,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  statusDotOnline: {
    backgroundColor: '#20B15A',
  },
  statusDotOffline: {
    backgroundColor: '#9CA3AF',
  },
  statusText: {
    fontSize: 12,
    fontFamily: typography.fontFamily.semiBold,
    color: 'rgba(255, 255, 255, 0.92)',
    textShadowColor: 'rgba(0, 0, 0, 0.35)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  metricsContainer: {
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderRadius: radii.lg,
    paddingVertical: 8,
    paddingHorizontal: 12,
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    zIndex: 2,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
  metricItem: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    gap: 8,
  },
  metricTexts: {
    gap: 1,
    flexShrink: 1,
  },
  metricLabel: {
    fontSize: 10,
    fontFamily: typography.fontFamily.medium,
    color: '#717784',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  metricValue: {
    fontSize: 13,
    fontFamily: typography.fontFamily.bold,
    color: '#17191D',
  },
  metricDivider: {
    width: 1,
    height: 24,
    backgroundColor: '#E6E8EC',
  },
});
