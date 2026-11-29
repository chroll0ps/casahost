/**
 * CASAHOST Owner Mobile — Rooms Directory Screen
 * 
 * Strict visual reconstruction of:
 * `design-reference v3/all rooms.png`
 * 
 * Connected 100% to real Spring Boot backend contracts:
 * - GET /api/owner/properties/{id}/rooms
 * - GET /api/owner/rooms/{roomId}/devices (for real counts and category badges)
 */

import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Image,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  LayoutGrid,
  ChevronRight,
  Armchair,
  Bed,
  Bath,
  MoreHorizontal,
  DoorClosed,
} from 'lucide-react-native';

import { useAppStore } from '../../state/app-store';
import { useOwnerRooms } from '../../hooks/useRooms';
import { useOwnerRoomDevices } from '../../hooks/useDevices';
import { RoomVisual } from '../../components/rooms/RoomVisual';
import { RoomCardParticles } from '../../components/rooms/RoomCardParticles';
import { DeviceIcon } from '../../components/devices/DeviceIcon';
import { OwnerRoomDto } from '../../types/room';
import { RootStackParamList } from '../../navigation/types';
import { colors, shadows } from '../../design-system';
import { CasaHeaderAction, CasaScreenHeader } from '../../components/navigation/CasaScreenHeader';
import { CasaHeroGradient } from '../../components/ui/CasaHeroGradient';
import { typography } from '../../design-system/tokens/typography';

const RoomCardItem: React.FC<{
  room: OwnerRoomDto;
  onPress: () => void;
}> = ({ room, onPress }) => {
  const { data: devices } = useOwnerRoomDevices(room.id);

  const deviceCount = devices ? devices.length : 0;
  // operationalState represents availability of the controller serving the device (ControllerAvailability)
  // Truthful Owner-facing representation: Available Devices
  const availableCount = devices
    ? devices.filter((d) => d.operationalState === 'ONLINE').length
    : 0;

  // Derive unique device types present in this room
  const deviceTypes = useMemo(() => {
    if (!devices) return [];
    return Array.from(new Set(devices.map((d) => d.deviceType)));
  }, [devices]);

  return (
    <TouchableOpacity
      style={styles.roomCard}
      activeOpacity={0.8}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Open room ${room.name}`}
    >
      {/* Subtle luxury ambient particle shimmer in background */}
      <RoomCardParticles />

      {/* Left Room Thumbnail Graphic (Flagship RoomVisual with generated photo) */}
      <View style={styles.thumbnailWrapper}>
        <RoomVisual
          roomType={room.type}
          roomName={room.name}
          width={96}
          height={74}
          borderRadius={14}
        />
      </View>

      {/* Middle Content */}
      <View style={styles.roomCardMiddle}>
        <Text style={styles.roomCardTitle} numberOfLines={1}>
          {room.name}
        </Text>

        <View style={styles.roomStatusRow}>
          <View style={availableCount > 0 ? styles.onlineDot : styles.offlineDot} />
          <Text style={styles.roomStatusText}>
            {deviceCount} Devices • {availableCount} Available
          </Text>
        </View>

        {/* Device Category Badges Row (Centralized DeviceIcon System) */}
        <View style={styles.deviceBadgesRow}>
          {deviceTypes.length === 0 ? (
            <Text style={styles.noDevicesText}>No devices</Text>
          ) : (
            deviceTypes.slice(0, 4).map((type, idx) => (
              <DeviceIcon
                key={`${type}-${idx}`}
                type={type}
                size={13}
                badgeSize={24}
              />
            ))
          )}
          {deviceTypes.length > 4 && (
            <View style={styles.deviceMoreBadge}>
              <Text style={styles.deviceMoreText}>+{deviceTypes.length - 4}</Text>
            </View>
          )}
        </View>
      </View>

      {/* Right Chevron Button */}
      <View style={styles.chevronCircle}>
        <ChevronRight size={16} color="#717784" strokeWidth={2} />
      </View>
    </TouchableOpacity>
  );
};


export const RoomsScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const selectedPropertyId = useAppStore((s) => s.selectedPropertyId);

  const {
    data: rooms,
    isLoading,
    refetch,
  } = useOwnerRooms(selectedPropertyId);

  // Active filter chip: 'ALL' | 'LIVING' | 'BEDROOM' | 'UTILITY' | 'OTHER'
  const [activeFilter, setActiveFilter] = useState<'ALL' | 'LIVING' | 'BEDROOM' | 'UTILITY' | 'OTHER'>('ALL');

  const filteredRooms = useMemo(() => {
    if (!rooms) return [];
    if (activeFilter === 'ALL') return rooms;
    if (activeFilter === 'LIVING') {
      return rooms.filter((r) => r.type === 'LIVING_ROOM' || r.type === 'DINING_ROOM');
    }
    if (activeFilter === 'BEDROOM') {
      return rooms.filter((r) => r.type === 'BEDROOM' || r.type === 'MASTER_BEDROOM');
    }
    if (activeFilter === 'UTILITY') {
      return rooms.filter((r) => r.type === 'KITCHEN' || r.type === 'BATHROOM');
    }
    return rooms.filter(
      (r) =>
        r.type !== 'LIVING_ROOM' &&
        r.type !== 'DINING_ROOM' &&
        r.type !== 'BEDROOM' &&
        r.type !== 'MASTER_BEDROOM' &&
        r.type !== 'KITCHEN' &&
        r.type !== 'BATHROOM'
    );
  }, [rooms, activeFilter]);

  const [isRefreshing, setIsRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await refetch();
    setIsRefreshing(false);
  }, [refetch]);

  return (
    <View style={styles.screenContainer}>
      <CasaScreenHeader
        title="Rooms"
        subtitle={'Explore and manage every room\nin your home.'}
        onBack={() => navigation.navigate('Main', { screen: 'Home' })}
        backAccessibilityLabel="Go back to Home"
        right={(
          <CasaHeaderAction accessibilityLabel="Room layout">
            <LayoutGrid size={18} color="#17191D" strokeWidth={2} />
          </CasaHeaderAction>
        )}
      />

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 90 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
          />
        }
      >
        {/* HERO OVERVIEW CARD (V3 Design Reference) */}
        <View style={styles.heroCard} testID="rooms-hero">
          <View style={styles.heroRight} testID="rooms-header-cutaway-wrapper">
            <Image
              source={require('../../../assets/rooms/rooms_header_cutaway_mobile.png')}
              style={styles.heroCutawayImage}
              resizeMode="contain"
              testID="rooms-hero-cutaway"
              accessible={true}
              accessibilityRole="image"
              accessibilityLabel="Isometric cutaway of a luxury home"
            />
          </View>
          <CasaHeroGradient variant="rooms" testID="rooms-hero-gradient" />
          <View style={styles.heroLeft}>
            <Text style={styles.heroTotalRoomsLabel}>Total Rooms</Text>
            <Text style={styles.heroTotalRoomsValue} testID="rooms-total-count">
              {rooms ? rooms.length : 0}
            </Text>

            <View style={styles.heroStatusRow}>
              <View style={styles.heroGreenDot} />
              <Text style={styles.heroStatusLabel}>All systems operational</Text>
            </View>

            <TouchableOpacity
              style={styles.homeOverviewButton}
              onPress={() => navigation.navigate('Main', { screen: 'Home' })}
              accessibilityRole="button"
              testID="rooms-home-overview"
            >
              <Text style={styles.homeOverviewText}>Home Overview</Text>
              <ChevronRight size={14} color={colors.primary} />
            </TouchableOpacity>
          </View>

        </View>


        {/* FILTER CHIPS ROW */}
        <View style={styles.filterChipsRowWrapper}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterChipsScroll}
          >
            <TouchableOpacity
              style={[styles.filterChip, activeFilter === 'ALL' && styles.filterChipActive]}
              onPress={() => setActiveFilter('ALL')}
              accessibilityRole="tab"
            >
              <LayoutGrid size={14} color={activeFilter === 'ALL' ? '#FFFFFF' : '#717784'} />
              <Text
                style={[
                  styles.filterChipText,
                  activeFilter === 'ALL' && styles.filterChipTextActive,
                ]}
              >
                All Rooms
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.filterChip, activeFilter === 'LIVING' && styles.filterChipActive]}
              onPress={() => setActiveFilter('LIVING')}
              accessibilityRole="tab"
            >
              <Armchair size={14} color={activeFilter === 'LIVING' ? '#FFFFFF' : '#717784'} />
              <Text
                style={[
                  styles.filterChipText,
                  activeFilter === 'LIVING' && styles.filterChipTextActive,
                ]}
              >
                Living
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.filterChip, activeFilter === 'BEDROOM' && styles.filterChipActive]}
              onPress={() => setActiveFilter('BEDROOM')}
              accessibilityRole="tab"
            >
              <Bed size={14} color={activeFilter === 'BEDROOM' ? '#FFFFFF' : '#717784'} />
              <Text
                style={[
                  styles.filterChipText,
                  activeFilter === 'BEDROOM' && styles.filterChipTextActive,
                ]}
              >
                Bedroom
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.filterChip, activeFilter === 'UTILITY' && styles.filterChipActive]}
              onPress={() => setActiveFilter('UTILITY')}
              accessibilityRole="tab"
            >
              <Bath size={14} color={activeFilter === 'UTILITY' ? '#FFFFFF' : '#717784'} />
              <Text
                style={[
                  styles.filterChipText,
                  activeFilter === 'UTILITY' && styles.filterChipTextActive,
                ]}
              >
                Utility
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.filterChip, activeFilter === 'OTHER' && styles.filterChipActive]}
              onPress={() => setActiveFilter('OTHER')}
              accessibilityRole="tab"
            >
              <MoreHorizontal size={14} color={activeFilter === 'OTHER' ? '#FFFFFF' : '#717784'} />
              <Text
                style={[
                  styles.filterChipText,
                  activeFilter === 'OTHER' && styles.filterChipTextActive,
                ]}
              >
                Other
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>

        {/* ROOM CARDS LIST */}
        {isLoading ? (
          <View style={styles.loadingWrapper}>
            <ActivityIndicator size="small" color={colors.primary} />
          </View>
        ) : filteredRooms.length === 0 ? (
          <View style={styles.emptyRoomsCard}>
            <DoorClosed size={40} color="#9CA3AF" style={{ marginBottom: 12 }} />
            <Text style={styles.emptyRoomsTitle}>No Rooms Found</Text>
            <Text style={styles.emptyRoomsSubtitle}>
              No rooms match your filter or none are configured for this property.
            </Text>
          </View>
        ) : (
          <View style={styles.roomsListContainer}>
            {filteredRooms.map((room) => (
              <RoomCardItem
                key={room.id}
                room={room}
                onPress={() => navigation.navigate('RoomDetails', { roomId: room.id })}
              />
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  screenContainer: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  heroCard: {
    backgroundColor: '#FFF9F3',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E9DED3',
    overflow: 'hidden',
    position: 'relative',
    minHeight: 158,
    padding: 16,
    justifyContent: 'center',
    marginBottom: 20,
    ...shadows.subtle,
  },
  heroLeft: {
    width: '68%',
    zIndex: 1,
  },
  heroTotalRoomsLabel: {
    fontFamily: typography.fontFamily.semiBold,
    fontSize: 18,
    fontWeight: '600',
    letterSpacing: -0.2,
    color: colors.textSecondary,
    marginBottom: 4,
  },
  heroTotalRoomsValue: {
    fontSize: 34,
    fontFamily: typography.fontFamily.bold,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 4,
  },
  heroStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  heroGreenDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: colors.success,
    marginRight: 6,
  },
  heroStatusLabel: {
    fontFamily: typography.fontFamily.regular,
    fontSize: 13,
    color: colors.textSecondary,
    flexShrink: 1,
  },
  homeOverviewButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F0E3D8',
    alignSelf: 'flex-start',
  },
  homeOverviewText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
  },
  heroRight: {
    position: 'absolute',
    right: -8,
    top: -3,
    bottom: -3,
    width: '66%',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 0,
  },
  heroCutawayImage: {
    width: '100%',
    height: '100%',
  },
  filterChipsRowWrapper: {
    marginBottom: 16,
    marginHorizontal: -20,
  },
  filterChipsScroll: {
    paddingHorizontal: 20,
    gap: 10,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6E8EC',
  },
  filterChipActive: {
    backgroundColor: '#FF5A0A',
    borderColor: '#FF5A0A',
  },
  filterChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#717784',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
  },
  roomsListContainer: {
    gap: 12,
  },
  roomCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    padding: 12,
    ...shadows.card,
  },
  thumbnailWrapper: {
    marginRight: 14,
  },
  roomCardMiddle: {
    flex: 1,
  },
  roomCardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#17191D',
    marginBottom: 4,
  },
  roomStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  onlineDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#20B15A',
    marginRight: 6,
  },
  offlineDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#9CA3AF',
    marginRight: 6,
  },
  roomStatusText: {
    fontSize: 12,
    color: '#717784',
  },
  deviceBadgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  deviceBadge: {
    width: 26,
    height: 26,
    borderRadius: 6,
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  noDevicesText: {
    fontSize: 11,
    color: '#9CA3AF',
    fontStyle: 'italic',
  },
  deviceMoreBadge: {
    paddingHorizontal: 6,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deviceMoreText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#717784',
  },
  chevronCircle: {

    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
  },
  loadingWrapper: {
    paddingVertical: 30,
    alignItems: 'center',
  },
  emptyRoomsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    padding: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyRoomsTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#17191D',
    marginBottom: 6,
  },
  emptyRoomsSubtitle: {
    fontSize: 13,
    color: '#717784',
    textAlign: 'center',
    lineHeight: 18,
    maxWidth: 260,
  },
});
