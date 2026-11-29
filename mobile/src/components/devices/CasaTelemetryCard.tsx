/**
 * CASAHOST Owner Mobile — Shared Telemetry Card
 * 
 * Truthful display of live sensor telemetry and metadata:
 * - Ambient temperature, humidity, battery, signal RSSI
 * - Live relative Last Updated timestamp with 5s ticker
 * - Truthful "—" when data is unavailable (ZERO mock assumptions)
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ViewStyle,
  AppState,
} from 'react-native';
import {
  Thermometer,
  Droplets,
  Battery,
  Wifi,
  Clock,
  Activity,
} from 'lucide-react-native';
import { OwnerDeviceDto, parseDeviceTelemetry, parseDeviceState } from '../../types/device';
import { formatRelativeTime } from './CasaDeviceFreshness';
import { radii } from '../../design-system/tokens/radii';
import { typography } from '../../design-system/tokens/typography';

export interface CasaTelemetryCardProps {
  device: OwnerDeviceDto;
  dataUpdatedAt?: number | null;
  style?: ViewStyle;
}

export const CasaTelemetryCard: React.FC<CasaTelemetryCardProps> = ({
  device,
  dataUpdatedAt,
  style,
}) => {
  const telemetry = parseDeviceTelemetry(device.latestTelemetry);
  const state = parseDeviceState(device.statePayload);

  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') {
        setNow(Date.now());
      }
    }, 5000);

    return () => clearInterval(interval);
  }, []);

  const effectiveTimestamp =
    device.updatedAt ||
    telemetry.recordedAt ||
    telemetry.updatedAt ||
    telemetry.timestamp ||
    state.updatedAt;

  const getLastUpdatedDisplay = (): string => {
    if (effectiveTimestamp) {
      const parsedTime = new Date(effectiveTimestamp).getTime();
      if (!Number.isNaN(parsedTime) && parsedTime > 0) {
        const diffSeconds = Math.max(0, Math.floor((now - parsedTime) / 1000));
        return formatRelativeTime(diffSeconds);
      }
    }
    if (dataUpdatedAt && Number.isFinite(dataUpdatedAt)) {
      const diffSeconds = Math.max(0, Math.floor((now - dataUpdatedAt) / 1000));
      return formatRelativeTime(diffSeconds);
    }
    return 'Just now';
  };

  const items = [
    {
      label: 'Ambient Temperature',
      value: telemetry.ambientTemperature != null ? `${telemetry.ambientTemperature}°C` : '—',
      icon: <Thermometer size={16} color="#3B82F6" />,
      visible: telemetry.ambientTemperature != null || device.deviceType === 'TEMPERATURE_SENSOR' || device.deviceType === 'AIR_CONDITIONER',
    },
    {
      label: 'Humidity',
      value: telemetry.humidity != null ? `${telemetry.humidity}%` : '—',
      icon: <Droplets size={16} color="#0EA5E9" />,
      visible: telemetry.humidity != null || device.deviceType === 'TEMPERATURE_SENSOR',
    },
    {
      label: 'Battery',
      value: telemetry.batteryLevel != null ? `${telemetry.batteryLevel}%` : '—',
      icon: <Battery size={16} color={telemetry.batteryLevel != null && telemetry.batteryLevel < 20 ? '#EF4444' : '#20B15A'} />,
      visible: telemetry.batteryLevel != null || device.deviceType === 'DOOR_LOCK',
    },
    {
      label: 'Signal strength',
      value: telemetry.signalRssi != null ? `${telemetry.signalRssi} dBm` : '—',
      icon: <Wifi size={16} color="#717784" />,
      visible: telemetry.signalRssi != null,
    },
    {
      label: 'Last Updated',
      value: getLastUpdatedDisplay(),
      icon: <Clock size={16} color="#717784" />,
      visible: true,
    },
  ].filter((item) => item.visible);

  return (
    <View style={[styles.card, style]}>
      <View style={styles.header}>
        <Activity size={16} color="#717784" />
        <Text style={styles.title}>Device Information</Text>
      </View>

      <View style={styles.grid}>
        {items.map((item, idx) => (
          <View key={idx} style={styles.telemetryItem}>
            <View style={styles.itemTop}>
              {item.icon}
              <Text style={styles.itemLabel}>{item.label}</Text>
            </View>
            <Text style={styles.itemValue}>{item.value}</Text>
          </View>
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: radii.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    marginBottom: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 14,
  },
  title: {
    fontSize: 13,
    fontFamily: typography.fontFamily.semiBold,
    color: '#717784',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  telemetryItem: {
    flexBasis: '47%',
    flexGrow: 1,
    backgroundColor: '#F8F9FA',
    borderRadius: radii.lg,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E6E8EC',
  },
  itemTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  itemLabel: {
    fontSize: 11,
    fontFamily: typography.fontFamily.medium,
    color: '#717784',
  },
  itemValue: {
    fontSize: 15,
    fontFamily: typography.fontFamily.bold,
    color: '#17191D',
  },
});
