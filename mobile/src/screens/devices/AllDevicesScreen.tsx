/**
 * CASAHOST Owner Mobile — All Devices Screen
 * 
 * Strict implementation of M4 All Devices architecture:
 * - Real authorized devices from GET /api/owner/devices
 * - Compact flagship rows: DEVICE | ROOM | STATUS | CURRENT STATE | CONTROL | ACTIONS (⋯)
 * - Category filter chips derived from real DeviceTypes
 * - Search by device name or room name
 * - Switchable inline quick controls with "⋯" action menu
 * - Tap row -> navigate to DeviceDetailsScreen
 */

import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  TextInput,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, RouteProp, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Search, X, SlidersHorizontal } from 'lucide-react-native';

import { useOwnerScopedDevices } from '../../hooks/useDevices';
import { deviceKeys } from '../../state/device-keys';
import { OwnerDeviceDto } from '../../types/device';
import { applyOptimisticDeviceCapabilities, normalizeDeviceCapabilities } from '../../utils/device-capabilities';
import {
  getDefaultQuickControl,
  getDeviceQuickControls,
  QuickControlType,
} from '../../utils/quick-controls-registry';
import { DeviceIcon, getDeviceCategoryMeta } from '../../components/devices/DeviceIcon';
import { DeviceInlineControlRenderer } from '../../components/devices/DeviceInlineControlRenderer';
import { DeviceQuickControlMenu } from '../../components/devices/DeviceQuickControlMenu';
import { useDeviceCommand } from '../../hooks/useDeviceCommand';
import { RootStackParamList } from '../../navigation/types';
import { colors } from '../../design-system/tokens/colors';
import { radii } from '../../design-system/tokens/radii';
import { typography } from '../../design-system/tokens/typography';

// Individual Compact Row Component
interface DeviceCompactRowProps {
  device: OwnerDeviceDto;
  onPressDetails: (deviceId: number) => void;
}

const DeviceCompactRow: React.FC<DeviceCompactRowProps> = React.memo(({ device, onPressDetails }) => {
  const confirmedCaps = useMemo(() => normalizeDeviceCapabilities(device), [device]);
  const availableControls = useMemo(() => getDeviceQuickControls(device, confirmedCaps), [device, confirmedCaps]);
  
  // Local presentation-only switchable control state
  const [selectedControl, setSelectedControl] = useState<QuickControlType>(() =>
    getDefaultQuickControl(device, confirmedCaps)
  );

  const {
    executeCommand,
    executeDebouncedTemperature,
    isUpdating,
    updatingCapability,
    noticeMessage,
    optimisticCommands,
  } = useDeviceCommand({
    deviceId: device.id,
    roomId: device.roomId,
    propertyId: device.propertyId,
  });
  const caps = applyOptimisticDeviceCapabilities(confirmedCaps, optimisticCommands);

  const isOnline = device.operationalState === 'ONLINE';

  return (
    <View style={styles.rowWrapper}>
      <TouchableOpacity
        style={styles.rowContainer}
        onPress={() => onPressDetails(device.id)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`View ${device.displayName} details`}
      >
        {/* Left: Device Icon */}
        <DeviceIcon
          type={device.deviceType}
          size={18}
          badgeSize={38}
        />

        {/* Center-Left: Name, Room, State */}
        <View style={styles.rowInfoColumn}>
          <View style={styles.rowNameLine}>
            <Text style={styles.rowDeviceName} numberOfLines={1}>
              {device.displayName}
            </Text>
            <View style={[styles.statusDot, isOnline ? styles.statusDotOnline : styles.statusDotOffline]} />
          </View>

          <View style={styles.rowSubLine}>
            <Text style={styles.rowRoomText} numberOfLines={1}>
              {device.roomName || 'Unassigned'}
            </Text>
            <Text style={styles.rowBullet}>•</Text>
            <Text style={styles.rowStateText} numberOfLines={1}>
              {caps.stateSummary}
            </Text>
          </View>
        </View>

        {/* Center-Right: Inline Control (stops propagation so row tap opens details) */}
        <View style={styles.rowControlSlot} onStartShouldSetResponder={() => true}>
          <DeviceInlineControlRenderer
            device={device}
            caps={caps}
            selectedType={selectedControl}
            onPowerToggle={(turnOn) => executeCommand(turnOn ? 'TURN_ON' : 'TURN_OFF', undefined, device.statePayload)}
            onTemperatureChange={(temp) => executeDebouncedTemperature(temp, device.statePayload)}
            onModeSelect={(mode) => executeCommand('SET_MODE', { mode }, device.statePayload)}
            onFanSelect={(speed) => executeCommand('SET_FAN_SPEED', { fanSpeed: speed }, device.statePayload)}
            onBrightnessChange={(brightness) => executeCommand('SET_BRIGHTNESS', { brightness }, device.statePayload)}
            onCurtainOpen={() => executeCommand('OPEN', undefined, device.statePayload)}
            onCurtainClose={() => executeCommand('CLOSE', undefined, device.statePayload)}
            onCurtainPositionChange={(position) => executeCommand('SET_POSITION', { position }, device.statePayload)}
            onLock={() => executeCommand('LOCK', undefined, device.statePayload)}
            onUnlock={() => executeCommand('UNLOCK', undefined, device.statePayload)}
            isUpdating={isUpdating}
            updatingCapability={updatingCapability}
          />
        </View>

        {/* Right: Switchable Control Action Menu (...) */}
        <View style={styles.rowActionSlot} onStartShouldSetResponder={() => true}>
          <DeviceQuickControlMenu
            options={availableControls}
            selectedType={selectedControl}
            onSelectType={setSelectedControl}
            deviceName={device.displayName}
          />
        </View>
      </TouchableOpacity>

      {noticeMessage && (
        <View style={styles.noticeBanner}>
          <Text style={styles.noticeText}>{noticeMessage}</Text>
        </View>
      )}
    </View>
  );
});
DeviceCompactRow.displayName = 'DeviceCompactRow';

export const AllDevicesScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'AllDevices'>>();
  const queryClient = useQueryClient();

  const filterRoomId = route.params?.roomId;
  const filterPropertyId = route.params?.propertyId;

  const {
    data: allDevices,
    isLoading,
    isFetching,
    isStale,
    refetch,
  } = useOwnerScopedDevices(filterRoomId ?? null, filterPropertyId ?? null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [isRefreshing, setIsRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await refetch();
    setIsRefreshing(false);
  }, [refetch]);

  // Mandates #3 & #4: Refetch authoritative all devices state when screen is focused
  useFocusEffect(
    useCallback(() => {
      if (isStale && !isFetching) void refetch();
    }, [isFetching, isStale, refetch])
  );

  // Derive categories from real devices
  const categoryChips = useMemo(() => {
    if (!allDevices) return [{ id: 'ALL', label: 'All' }];

    const typesSet = new Set<string>();
    allDevices.forEach((d) => {
      if (d.deviceType) typesSet.add(d.deviceType);
    });

    const chips = [{ id: 'ALL', label: 'All' }];
    Array.from(typesSet).sort().forEach((type) => {
      const meta = getDeviceCategoryMeta(type);
      chips.push({ id: type, label: meta.label });
    });

    return chips;
  }, [allDevices]);

  // Filtered devices list
  const filteredDevices = useMemo(() => {
    if (!allDevices) return [];

    return allDevices.filter((d) => {
      // Room / Property filter from navigation params if supplied
      if (filterRoomId != null && d.roomId !== filterRoomId) return false;
      if (filterPropertyId != null && d.propertyId !== filterPropertyId) return false;

      // Category filter
      if (selectedCategory !== 'ALL' && d.deviceType !== selectedCategory) {
        return false;
      }

      // Search query filter
      if (searchQuery.trim().length > 0) {
        const query = searchQuery.toLowerCase().trim();
        const matchName = d.displayName.toLowerCase().includes(query);
        const matchRoom = (d.roomName || '').toLowerCase().includes(query);
        const matchType = (d.deviceType || '').toLowerCase().includes(query);
        return matchName || matchRoom || matchType;
      }

      return true;
    });
  }, [allDevices, filterRoomId, filterPropertyId, selectedCategory, searchQuery]);

  const handlePressDetails = useCallback(
    (deviceId: number) => {
      const cachedDevice = allDevices?.find((device) => device.id === deviceId);
      if (cachedDevice) queryClient.setQueryData(deviceKeys.detail(deviceId), cachedDevice);
      navigation.navigate('DeviceDetails', { deviceId });
    },
    [allDevices, navigation, queryClient]
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ArrowLeft size={22} color="#17191D" />
        </TouchableOpacity>

        <Text style={styles.headerTitle}>All Devices</Text>

        <View style={styles.deviceCountBadge}>
          <Text style={styles.deviceCountText}>{filteredDevices.length}</Text>
        </View>
      </View>

      {/* Search Bar */}
      <View style={styles.searchWrapper}>
        <View style={styles.searchContainer}>
          <Search size={18} color="#717784" />
          <TextInput
            style={styles.searchInput}
            placeholder="Search devices or rooms..."
            placeholderTextColor="#9CA3AF"
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <X size={16} color="#717784" />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Filter Chips Bar */}
      <View style={styles.chipsWrapper}>
        <FlatList
          horizontal
          data={categoryChips}
          keyExtractor={(item) => item.id}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsContent}
          renderItem={({ item }) => {
            const isSelected = selectedCategory === item.id;
            return (
              <TouchableOpacity
                style={[styles.chip, isSelected && styles.chipSelected]}
                onPress={() => setSelectedCategory(item.id)}
                activeOpacity={0.7}
              >
                <Text style={[styles.chipText, isSelected && styles.chipTextSelected]}>
                  {item.label}
                </Text>
              </TouchableOpacity>
            );
          }}
        />
      </View>

      {/* Devices List */}
      {isLoading && !allDevices ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : filteredDevices.length === 0 ? (
        <View style={styles.emptyContainer}>
          <SlidersHorizontal size={36} color="#9CA3AF" />
          <Text style={styles.emptyTitle}>No Devices Found</Text>
          <Text style={styles.emptySubtitle}>
            {searchQuery.length > 0
              ? `No devices matched "${searchQuery}".`
              : 'No devices found matching the selected filter.'}
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredDevices}
          keyExtractor={(item) => item.id.toString()}
          contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 30 }]}
          showsVerticalScrollIndicator={false}
          initialNumToRender={10}
          maxToRenderPerBatch={8}
          windowSize={7}
          removeClippedSubviews
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary}
            />
          }
          renderItem={({ item }) => (
            <DeviceCompactRow device={item} onPressDetails={handlePressDetails} />
          )}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E6E8EC',
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F8F9FA',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontFamily: typography.fontFamily.bold,
    color: '#17191D',
  },
  deviceCountBadge: {
    backgroundColor: '#FFF4ED',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  deviceCountText: {
    fontSize: 12,
    fontFamily: typography.fontFamily.bold,
    color: colors.primary,
  },
  searchWrapper: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    borderRadius: radii.lg,
    paddingHorizontal: 12,
    height: 40,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: typography.fontFamily.regular,
    color: '#17191D',
    paddingVertical: 0,
  },
  chipsWrapper: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E6E8EC',
    paddingBottom: 10,
  },
  chipsContent: {
    paddingHorizontal: 16,
    gap: 8,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radii.full,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E6E8EC',
  },
  chipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: 13,
    fontFamily: typography.fontFamily.medium,
    color: '#717784',
  },
  chipTextSelected: {
    color: '#FFFFFF',
  },
  listContent: {
    padding: 16,
    gap: 10,
  },
  rowWrapper: {
    backgroundColor: '#FFFFFF',
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    overflow: 'hidden',
  },
  rowContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12,
  },
  rowInfoColumn: {
    flex: 1,
    gap: 3,
  },
  rowNameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowDeviceName: {
    fontSize: 14,
    fontFamily: typography.fontFamily.semiBold,
    color: '#17191D',
    flexShrink: 1,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusDotOnline: {
    backgroundColor: '#20B15A',
  },
  statusDotOffline: {
    backgroundColor: '#9CA3AF',
  },
  rowSubLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  rowRoomText: {
    fontSize: 12,
    fontFamily: typography.fontFamily.regular,
    color: '#717784',
    maxWidth: 90,
  },
  rowBullet: {
    fontSize: 11,
    color: '#9CA3AF',
  },
  rowStateText: {
    fontSize: 12,
    fontFamily: typography.fontFamily.medium,
    color: '#717784',
    flexShrink: 1,
  },
  rowControlSlot: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  rowActionSlot: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  noticeBanner: {
    backgroundColor: '#FFF4ED',
    borderTopWidth: 1,
    borderTopColor: '#FED7AA',
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  noticeText: {
    fontSize: 11,
    fontFamily: typography.fontFamily.medium,
    color: colors.primary,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
    gap: 10,
  },
  emptyTitle: {
    fontSize: 16,
    fontFamily: typography.fontFamily.bold,
    color: '#17191D',
  },
  emptySubtitle: {
    fontSize: 13,
    fontFamily: typography.fontFamily.regular,
    color: '#717784',
    textAlign: 'center',
  },
});
