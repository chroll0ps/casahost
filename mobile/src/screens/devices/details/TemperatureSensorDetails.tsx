/**
 * CASAHOST Owner Mobile — Dynamic Temperature Sensor Details
 * 
 * Purpose-built screen for Climate & Temperature Sensors (Read-only telemetry).
 */

import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { Thermometer, Droplets, ShieldCheck } from 'lucide-react-native';
import { OwnerDeviceDto, parseDeviceTelemetry } from '../../../types/device';
import { NormalizedDeviceCapabilities } from '../../../utils/device-capabilities';
import { CasaDeviceHero } from '../../../components/devices/CasaDeviceHero';
import { CasaTelemetryCard } from '../../../components/devices/CasaTelemetryCard';
import { CasaDeviceFreshness } from '../../../components/devices/CasaDeviceFreshness';
import { radii } from '../../../design-system/tokens/radii';
import { typography } from '../../../design-system/tokens/typography';

export interface TemperatureSensorDetailsProps {
  device: OwnerDeviceDto;
  caps: NormalizedDeviceCapabilities;
  propertyName?: string;
  dataUpdatedAt?: number | null;
}

export const TemperatureSensorDetails: React.FC<TemperatureSensorDetailsProps> = ({
  device,
  caps,
  propertyName,
  dataUpdatedAt,
}) => {
  const telemetry = parseDeviceTelemetry(device.latestTelemetry);

  return (
    <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
      <CasaDeviceHero
        device={device}
        caps={caps}
        propertyName={propertyName}
      />

      <CasaDeviceFreshness
        updatedAt={device.updatedAt || telemetry.updatedAt || telemetry.timestamp}
        dataUpdatedAt={dataUpdatedAt}
        style={styles.freshnessContainer}
      />

      <View style={styles.metricsRow}>
        <View style={styles.metricCard}>
          <View style={[styles.iconCircle, { backgroundColor: '#EFF6FF' }]}>
            <Thermometer size={22} color="#3B82F6" />
          </View>
          <Text style={styles.metricLabel}>Ambient Temperature</Text>
          <Text style={styles.metricValue}>
            {telemetry.ambientTemperature != null ? `${telemetry.ambientTemperature.toFixed(1)}°C` : '—'}
          </Text>
        </View>

        <View style={styles.metricCard}>
          <View style={[styles.iconCircle, { backgroundColor: '#F0F9FF' }]}>
            <Droplets size={22} color="#0EA5E9" />
          </View>
          <Text style={styles.metricLabel}>Relative Humidity</Text>
          <Text style={styles.metricValue}>
            {telemetry.humidity != null ? `${telemetry.humidity}%` : '—'}
          </Text>
        </View>
      </View>

      <View style={styles.infoBanner}>
        <ShieldCheck size={16} color="#20B15A" />
        <Text style={styles.infoBannerText}>Continuous environmental monitoring active</Text>
      </View>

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
  metricsRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  metricCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: radii.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    alignItems: 'center',
    gap: 8,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
  },
  metricLabel: {
    fontSize: 12,
    fontFamily: typography.fontFamily.medium,
    color: '#717784',
    textAlign: 'center',
  },
  metricValue: {
    fontSize: 22,
    fontFamily: typography.fontFamily.bold,
    color: '#17191D',
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F0FDF4',
    padding: 12,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    marginBottom: 16,
  },
  infoBannerText: {
    fontSize: 13,
    fontFamily: typography.fontFamily.medium,
    color: '#15803D',
  },
});
