/**
 * CASAHOST Owner Mobile — Dynamic Presence Sensor Details
 * 
 * Purpose-built screen for Motion & Presence Sensors (Read-only monitoring).
 */

import React from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { UserCheck, HelpCircle } from 'lucide-react-native';
import { OwnerDeviceDto, parseDeviceTelemetry } from '../../../types/device';
import { NormalizedDeviceCapabilities } from '../../../utils/device-capabilities';
import { CasaDeviceHero } from '../../../components/devices/CasaDeviceHero';
import { CasaTelemetryCard } from '../../../components/devices/CasaTelemetryCard';
import { CasaDeviceFreshness } from '../../../components/devices/CasaDeviceFreshness';
import { radii } from '../../../design-system/tokens/radii';
import { typography } from '../../../design-system/tokens/typography';

export interface PresenceSensorDetailsProps {
  device: OwnerDeviceDto;
  caps: NormalizedDeviceCapabilities;
  propertyName?: string;
  dataUpdatedAt?: number | null;
}

export const PresenceSensorDetails: React.FC<PresenceSensorDetailsProps> = ({
  device,
  caps,
  propertyName,
  dataUpdatedAt,
}) => {
  const telemetry = parseDeviceTelemetry(device.latestTelemetry);
  const hasPresence = telemetry.presenceDetected === true || telemetry.motionDetected === true;
  const hasNoPresence = telemetry.presenceDetected === false || telemetry.motionDetected === false;
  const isUnknown = !hasPresence && !hasNoPresence;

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

      <View style={styles.presenceCard}>
        <View
          style={[
            styles.iconCircle,
            hasPresence
              ? styles.iconCircleActive
              : isUnknown
              ? styles.iconCircleUnknown
              : styles.iconCircleIdle,
          ]}
        >
          {isUnknown ? (
            <HelpCircle size={32} color="#717784" />
          ) : (
            <UserCheck size={32} color={hasPresence ? '#10B981' : '#9CA3AF'} />
          )}
        </View>

        <Text style={styles.presenceHeading}>
          {hasPresence
            ? 'Presence detected'
            : isUnknown
            ? 'Information unavailable'
            : 'No presence detected'}
        </Text>

        <Text style={styles.presenceSub}>
          {hasPresence
            ? 'Active presence detected in the monitored zone.'
            : isUnknown
            ? 'No current sensor reading is available.'
            : 'No presence detected in the monitored zone.'}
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
  presenceCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: radii.xl,
    padding: 24,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    alignItems: 'center',
    marginBottom: 16,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  iconCircleActive: {
    backgroundColor: '#ECFDF5',
  },
  iconCircleIdle: {
    backgroundColor: '#F3F4F6',
  },
  iconCircleUnknown: {
    backgroundColor: '#F3F4F6',
  },
  presenceHeading: {
    fontSize: 18,
    fontFamily: typography.fontFamily.bold,
    color: '#17191D',
    marginBottom: 6,
  },
  presenceSub: {
    fontSize: 13,
    fontFamily: typography.fontFamily.regular,
    color: '#717784',
    textAlign: 'center',
    lineHeight: 18,
    paddingHorizontal: 16,
  },
});
