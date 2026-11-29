/**
 * CASAHOST Owner Mobile — Dynamic Device Details Router Screen
 * 
 * Top-level container for Device Details:
 * - Fetches authoritative device state via GET /api/owner/devices/{id}
 * - Dynamically selects the purpose-built screen for the device type
 * - Provides clean navigation header & pull-to-refresh
 *
 * Fetches the authoritative device DTO, selects the device-specific detail
 * surface, and keeps focus refresh / manual refresh behavior intact.
 */

import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, RouteProp, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ArrowLeft, RotateCw } from 'lucide-react-native';

import { useOwnerDeviceDetail } from '../../hooks/useDevices';
import { normalizeDeviceCapabilities } from '../../utils/device-capabilities';
import { RootStackParamList } from '../../navigation/types';
import { colors, shadows } from '../../design-system';
import { typography } from '../../design-system/tokens/typography';

// Specialized Views
import { AcDeviceDetails } from './details/AcDeviceDetails';
import { LightDeviceDetails } from './details/LightDeviceDetails';
import { CurtainDeviceDetails } from './details/CurtainDeviceDetails';
import { DoorLockDeviceDetails } from './details/DoorLockDeviceDetails';
import { TemperatureSensorDetails } from './details/TemperatureSensorDetails';
import { GasSensorDetails } from './details/GasSensorDetails';
import { PresenceSensorDetails } from './details/PresenceSensorDetails';
import { HeatingDeviceDetails } from './details/HeatingDeviceDetails';
import { GenericDeviceDetails } from './details/GenericDeviceDetails';

export const DeviceDetailsScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'DeviceDetails'>>();

  const { deviceId } = route.params || {};

  const {
    data: device,
    isLoading,
    isFetching,
    isStale,
    error,
    refetch,
    dataUpdatedAt,
  } = useOwnerDeviceDetail(deviceId);

  const [isRefreshing, setIsRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await refetch();
    } finally {
      setIsRefreshing(false);
    }
  }, [refetch]);

  // Mandates #3 & #4: Refetch authoritative device details when screen is focused
  useFocusEffect(
    useCallback(() => {
      if (deviceId) {
        if (isStale && !isFetching) void refetch();
      }
    }, [deviceId, isFetching, isStale, refetch])
  );

  const renderHeader = (title: string, showRefresh = false) => (
    <View style={styles.topBar}>
      <TouchableOpacity
        style={styles.circleButton}
        onPress={() => navigation.goBack()}
        accessibilityRole="button"
        accessibilityLabel="Go back"
      >
        <ArrowLeft size={20} color="#17191D" strokeWidth={2} />
      </TouchableOpacity>
      <Text style={styles.topBarTitle} numberOfLines={1}>{title}</Text>
      {showRefresh ? (
        <TouchableOpacity
          style={styles.circleButton}
          onPress={onRefresh}
          disabled={isRefreshing}
          accessibilityRole="button"
          accessibilityLabel="Refresh state"
        >
          <RotateCw size={18} color={isRefreshing ? colors.primary : '#17191D'} strokeWidth={2} />
        </TouchableOpacity>
      ) : <View style={styles.circleButtonPlaceholder} />}
    </View>
  );

  if (!deviceId) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        {renderHeader('Device Details')}
        <View style={styles.centerContainer}>
          <Text style={styles.errorTitle}>Device Not Found</Text>
          <Text style={styles.errorSubtitle}>
            No device identifier was provided. Please select a valid device.
          </Text>
          <TouchableOpacity style={styles.retryButton} onPress={() => navigation.goBack()}>
            <Text style={styles.retryButtonText}>Go Back</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  if (isLoading && !device) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        {renderHeader('Device Details')}
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </View>
    );
  }

  if (error || !device) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        {renderHeader('Device Details')}
        <View style={styles.centerContainer}>
          <Text style={styles.errorTitle}>Device Unavailable</Text>
          <Text style={styles.errorSubtitle}>
            This device could not be loaded or is not authorized for your account.
          </Text>
          <TouchableOpacity style={styles.retryButton} onPress={() => void refetch()}>
            <Text style={styles.retryButtonText}>Retry</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const caps = normalizeDeviceCapabilities(device);
  const type = (device.deviceType || '').toUpperCase().trim();
  let body: React.ReactNode;
  switch (type) {
    case 'AIR_CONDITIONER':
    case 'HVAC':
    case 'AC':
      body = <AcDeviceDetails device={device} caps={caps} dataUpdatedAt={dataUpdatedAt} />;
      break;
    case 'LIGHT':
    case 'LAMP':
      body = <LightDeviceDetails device={device} caps={caps} dataUpdatedAt={dataUpdatedAt} />;
      break;
    case 'CURTAIN':
    case 'SHADE':
    case 'BLINDS':
      body = <CurtainDeviceDetails device={device} caps={caps} dataUpdatedAt={dataUpdatedAt} />;
      break;
    case 'DOOR_LOCK':
    case 'LOCK':
      body = <DoorLockDeviceDetails device={device} caps={caps} dataUpdatedAt={dataUpdatedAt} />;
      break;
    case 'TEMPERATURE_SENSOR':
    case 'TEMPERATURE':
    case 'THERMOSTAT':
      body = <TemperatureSensorDetails device={device} caps={caps} dataUpdatedAt={dataUpdatedAt} />;
      break;
    case 'GAS_SENSOR':
    case 'GAS':
    case 'SMOKE_SENSOR':
      body = <GasSensorDetails device={device} caps={caps} dataUpdatedAt={dataUpdatedAt} />;
      break;
    case 'PRESENCE_SENSOR':
    case 'PRESENCE':
    case 'MOTION':
      body = <PresenceSensorDetails device={device} caps={caps} dataUpdatedAt={dataUpdatedAt} />;
      break;
    case 'HEATING':
      body = <HeatingDeviceDetails device={device} caps={caps} dataUpdatedAt={dataUpdatedAt} />;
      break;
    default:
      body = <GenericDeviceDetails device={device} caps={caps} dataUpdatedAt={dataUpdatedAt} />;
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      {renderHeader(device.displayName, true)}
      {body}
    </View>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  circleButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6E8EC',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.card,
  },
  circleButtonPlaceholder: {
    width: 44,
    height: 44,
  },
  topBarTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#17191D',
    flex: 1,
    textAlign: 'center',
    marginHorizontal: 12,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  errorTitle: {
    fontSize: 18,
    fontFamily: typography.fontFamily.bold,
    color: '#17191D',
    marginBottom: 8,
    textAlign: 'center',
  },
  errorSubtitle: {
    fontSize: 14,
    fontFamily: typography.fontFamily.regular,
    color: '#717784',
    textAlign: 'center',
    marginBottom: 16,
  },
  retryButton: {
    backgroundColor: colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: typography.fontFamily.semiBold,
  },
});
