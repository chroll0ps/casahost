/**
 * CASAHOST Owner Mobile — Dynamic Gas Sensor Details
 * 
 * Purpose-built screen for Gas & Smoke Detectors (Read-only monitoring).
 * Purpose-built screen for Gas & Smoke Detectors (Read-only monitoring):
 * - Robust parsing of gasLevelPercent, gasPpm, gasAlarm, smokeAlarm
 * - Clear distinction between Hazard Detected, Normal Reading, and Unavailable
 * - Concentration & PPM reading cards
 * - Truthful freshness indicator (CasaDeviceFreshness)
 */

import React from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { AlertTriangle, ShieldCheck, HelpCircle } from 'lucide-react-native';
import { OwnerDeviceDto, parseDeviceState, parseDeviceTelemetry } from '../../../types/device';
import { NormalizedDeviceCapabilities } from '../../../utils/device-capabilities';
import { CasaDeviceHero } from '../../../components/devices/CasaDeviceHero';
import { CasaTelemetryCard } from '../../../components/devices/CasaTelemetryCard';
import { CasaDeviceFreshness } from '../../../components/devices/CasaDeviceFreshness';
import { radii } from '../../../design-system/tokens/radii';
import { typography } from '../../../design-system/tokens/typography';

export interface GasSensorDetailsProps {
  device: OwnerDeviceDto;
  caps: NormalizedDeviceCapabilities;
  propertyName?: string;
  dataUpdatedAt?: number | null;
}

export const GasSensorDetails: React.FC<GasSensorDetailsProps> = ({
  device,
  caps,
  propertyName,
  dataUpdatedAt,
}) => {
  const telemetry = parseDeviceTelemetry(device.latestTelemetry);
  const state = parseDeviceState(device.statePayload);

  const gasLevelPercent = telemetry.gasLevelPercent ?? state.gasLevelPercent ?? null;
  const gasPpm = telemetry.gasPpm ?? state.gasPpm ?? null;

  const isAlarm =
    telemetry.gasAlarm === true ||
    telemetry.smokeAlarm === true ||
    state.gasAlarm === true ||
    (gasLevelPercent != null && gasLevelPercent > 20);

  const isNormal =
    !isAlarm &&
    (telemetry.gasAlarm === false ||
      telemetry.smokeAlarm === false ||
      state.gasAlarm === false ||
      gasLevelPercent != null ||
      gasPpm != null ||
      (device.operationalState === 'ONLINE' && (device.latestTelemetry != null || device.statePayload != null)));

  const hasReading = gasLevelPercent != null || gasPpm != null;

  const getHeading = () => {
    if (isAlarm) return 'Warning: Hazard Detected';
    if (isNormal) return 'Normal Reading';
    return 'Information unavailable';
  };

  const getDescription = () => {
    if (isAlarm) {
      return 'Unsafe gas or smoke concentration detected in this area. Evacuate or ventilate immediately.';
    }
    if (isNormal) {
      if (gasPpm != null && gasLevelPercent != null) {
        return `Current reading is ${gasPpm} PPM (${gasLevelPercent}%). Levels are safe and within normal limits.`;
      }
      if (gasPpm != null) {
        return `Current reading is ${gasPpm} PPM. Levels are safe and within normal limits.`;
      }
      if (gasLevelPercent != null) {
        return `Current reading is ${gasLevelPercent}%. Levels are safe and within normal limits.`;
      }
      return 'Sensor is connected and environmental gas levels are safe.';
    }
    return 'No current sensor reading is available.';
  };

  return (
    <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
      <CasaDeviceHero
        device={device}
        caps={caps}
        propertyName={propertyName}
      />

      <CasaDeviceFreshness
        updatedAt={device.updatedAt || telemetry.updatedAt || telemetry.timestamp || state.timestamp}
        dataUpdatedAt={dataUpdatedAt}
        style={styles.freshnessContainer}
      />

      {hasReading ? (
        <View style={styles.metricsRow}>
          {gasLevelPercent != null ? (
            <View style={styles.metricCard}>
              <Text style={styles.metricCardLabel}>Concentration</Text>
              <Text style={[styles.metricCardValue, isAlarm ? styles.textAlarm : styles.textNormal]}>
                {gasLevelPercent}%
              </Text>
            </View>
          ) : null}
          {gasPpm != null ? (
            <View style={styles.metricCard}>
              <Text style={styles.metricCardLabel}>PPM Level</Text>
              <Text style={[styles.metricCardValue, isAlarm ? styles.textAlarm : styles.textNormal]}>
                {gasPpm} PPM
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={[styles.statusCard, isAlarm && styles.statusCardAlarm]}>
        <View
          style={[
            styles.iconCircle,
            isAlarm
              ? styles.iconAlarm
              : isNormal
              ? styles.iconNormal
              : styles.iconNeutral,
          ]}
        >
          {isAlarm ? (
            <AlertTriangle size={32} color="#EF4444" />
          ) : isNormal ? (
            <ShieldCheck size={32} color="#20B15A" />
          ) : (
            <HelpCircle size={32} color="#717784" />
          )}
        </View>

        <Text
          style={[
            styles.statusHeading,
            isAlarm
              ? styles.textAlarm
              : isNormal
              ? styles.textNormal
              : styles.textNeutral,
          ]}
        >
          {getHeading()}
        </Text>

        <Text style={styles.statusDescription}>
          {getDescription()}
        </Text>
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
    borderRadius: radii.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    alignItems: 'center',
  },
  metricCardLabel: {
    fontSize: 11,
    color: '#717784',
    fontFamily: typography.fontFamily.medium,
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  metricCardValue: {
    fontSize: 22,
    fontFamily: typography.fontFamily.bold,
  },
  statusCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: radii.xl,
    padding: 24,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    alignItems: 'center',
    marginBottom: 16,
  },
  statusCardAlarm: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  iconAlarm: {
    backgroundColor: '#FEE2E2',
  },
  iconNormal: {
    backgroundColor: '#DCFCE7',
  },
  iconNeutral: {
    backgroundColor: '#F3F4F6',
  },
  statusHeading: {
    fontSize: 18,
    fontFamily: typography.fontFamily.bold,
    marginBottom: 8,
    textAlign: 'center',
  },
  textAlarm: {
    color: '#DC2626',
  },
  textNormal: {
    color: '#15803D',
  },
  textNeutral: {
    color: '#717784',
  },
  statusDescription: {
    fontSize: 13,
    fontFamily: typography.fontFamily.regular,
    color: '#717784',
    textAlign: 'center',
    lineHeight: 19,
    paddingHorizontal: 12,
  },
});
