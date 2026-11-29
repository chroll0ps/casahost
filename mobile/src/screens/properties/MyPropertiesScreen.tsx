/**
 * CASAHOST Owner Mobile — My Properties Screen
 * 
 * Strict visual reconstruction of:
 * `design-reference v3/my properties.png`
 * 
 * Connected 100% to real Spring Boot backend contracts:
 * - GET /api/owner/properties
 * - GET /api/owner/properties/{id}/rooms (for room count)
 * - GET /api/owner/properties/{id}/devices (for device count)
 */

import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  ArrowLeft,
  Plus,
  Check,
  Armchair,
  Smartphone,
  Cpu,
  Building2,
} from 'lucide-react-native';

import { useOwnerProperties } from '../../hooks/useProperties';
import { useOwnerRooms } from '../../hooks/useRooms';
import { useOwnerPropertyDevices } from '../../hooks/useDevices';
import { useAppStore } from '../../state/app-store';
import { OwnerPropertyDto } from '../../types/property';
import { RootStackParamList } from '../../navigation/types';
import { colors, shadows } from '../../design-system';

const PropertyCardItem: React.FC<{
  property: OwnerPropertyDto;
  isSelected: boolean;
  onSelect: () => void;
}> = ({ property, isSelected, onSelect }) => {
  const { data: rooms } = useOwnerRooms(property.id);
  const { data: devices } = useOwnerPropertyDevices(property.id);

  const isOperational = property.status === 'ACTIVE';

  return (
    <TouchableOpacity
      style={styles.propertyCard}
      activeOpacity={0.9}
      onPress={onSelect}
      accessibilityRole="button"
      accessibilityLabel={`Select ${property.name}`}
      accessibilityState={{ selected: isSelected }}
    >
      {/* Top Image & Selected Badge */}
      <View style={styles.imageContainer}>
        <Image
          source={
            property.photoUrl
              ? { uri: property.photoUrl }
              : require('../../../assets/villa-hero.png')
          }
          style={styles.propertyImage}
          resizeMode="cover"
        />

        {/* Selected Orange Checkmark Badge */}
        {isSelected && (
          <View style={styles.selectedBadge}>
            <Check size={20} color="#FFFFFF" strokeWidth={2.8} />
          </View>
        )}
      </View>

      {/* Content Area */}
      <View style={styles.cardContent}>
        {/* Title & Status Row */}
        <View style={styles.titleRow}>
          <Text style={styles.propertyName} numberOfLines={1}>
            {property.name}
          </Text>

          <View
            style={[
              styles.statusPill,
              isOperational ? styles.statusPillActive : styles.statusPillOffline,
            ]}
          >
            <View
              style={[
                styles.statusDot,
                isOperational ? styles.statusDotActive : styles.statusDotOffline,
              ]}
            />
            <Text
              style={[
                styles.statusText,
                isOperational ? styles.statusTextActive : styles.statusTextOffline,
              ]}
            >
              {isOperational ? 'Operational' : 'Offline'}
            </Text>
          </View>
        </View>

        {/* Subtitle / Location */}
        <Text style={styles.propertyLocation} numberOfLines={1}>
          {property.city
            ? `${property.city}${property.country ? `, ${property.country}` : ''}`
            : property.address || 'Authorized Residence'}
        </Text>

        {/* 3-Column Metadata Row (V3 Reference Specification) */}
        <View style={styles.metadataRow}>
          {/* Col 1: Rooms */}
          <View style={styles.metaColumn}>
            <Armchair size={18} color="#717784" strokeWidth={1.8} />
            <Text style={styles.metaNumber}>{rooms ? rooms.length : '—'}</Text>
            <Text style={styles.metaLabel}>Rooms</Text>
          </View>

          <View style={styles.metaDivider} />

          {/* Col 2: Devices */}
          <View style={styles.metaColumn}>
            <Smartphone size={18} color="#717784" strokeWidth={1.8} />
            <Text style={styles.metaNumber}>{devices ? devices.length : '—'}</Text>
            <Text style={styles.metaLabel}>Devices</Text>
          </View>

          <View style={styles.metaDivider} />

          {/* Col 3: Controllers (GAP-PROP-01 neutral unavailable) */}
          <View style={styles.metaColumn}>
            <Cpu size={18} color="#717784" strokeWidth={1.8} />
            <Text style={styles.metaNumber}>—</Text>
            <Text style={styles.metaLabel}>Controllers</Text>
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );
};

export const MyPropertiesScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const selectedPropertyId = useAppStore((s) => s.selectedPropertyId);
  const setSelectedPropertyId = useAppStore((s) => s.setSelectedPropertyId);

  const { data: properties, isLoading, refetch } = useOwnerProperties();

  const [isRefreshing, setIsRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await refetch();
    setIsRefreshing(false);
  }, [refetch]);

  const handleSelectProperty = (id: number) => {
    setSelectedPropertyId(id);
    navigation.goBack();
  };

  return (
    <View style={[styles.screenContainer, { paddingTop: insets.top }]}>
      {/* TOP NAVIGATION BAR */}
      <View style={styles.topBar}>
        <TouchableOpacity
          style={styles.circleButton}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ArrowLeft size={20} color="#17191D" strokeWidth={2} />
        </TouchableOpacity>

        <Text style={styles.topBarTitle}>My Properties</Text>

        <View style={[styles.circleButton, { opacity: 0.5 }]}>
          <Plus size={20} color="#17191D" strokeWidth={2} />
        </View>
      </View>

      {/* CONTENT */}
      {isLoading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : !properties || properties.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Building2 size={48} color="#9CA3AF" style={{ marginBottom: 16 }} />
          <Text style={styles.emptyTitle}>No Properties Found</Text>
          <Text style={styles.emptySubtitle}>
            No properties are currently assigned to your owner account. Please contact your administrator.
          </Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 24 }]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary}
            />
          }
        >
          {properties.map((property) => (
            <PropertyCardItem
              key={property.id}
              property={property}
              isSelected={selectedPropertyId === property.id}
              onSelect={() => handleSelectProperty(property.id)}
            />
          ))}
        </ScrollView>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  screenContainer: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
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
  topBarTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#17191D',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 8,
    gap: 20,
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#17191D',
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 14,
    color: '#717784',
    textAlign: 'center',
    lineHeight: 20,
  },
  propertyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    overflow: 'hidden',
    ...shadows.card,
  },
  imageContainer: {
    height: 180,
    width: '100%',
    position: 'relative',
    backgroundColor: '#E5E7EB',
  },
  propertyImage: {
    width: '100%',
    height: '100%',
  },
  selectedBadge: {
    position: 'absolute',
    top: 14,
    right: 14,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FF5A0A',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    ...shadows.card,
  },
  cardContent: {
    padding: 20,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  propertyName: {
    fontSize: 18,
    fontWeight: '800',
    color: '#17191D',
    flex: 1,
    marginRight: 12,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  statusPillActive: {
    backgroundColor: '#ECFDF5',
  },
  statusPillOffline: {
    backgroundColor: '#F3F4F6',
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 6,
  },
  statusDotActive: {
    backgroundColor: '#20B15A',
  },
  statusDotOffline: {
    backgroundColor: '#9CA3AF',
  },
  statusText: {
    fontSize: 12,
    fontWeight: '600',
  },
  statusTextActive: {
    color: '#20B15A',
  },
  statusTextOffline: {
    color: '#717784',
  },
  propertyLocation: {
    fontSize: 13,
    color: '#717784',
    marginBottom: 18,
  },
  metadataRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F9FAFB',
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: '#F3F4F6',
  },
  metaColumn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  metaDivider: {
    width: 1,
    height: 20,
    backgroundColor: '#E5E7EB',
  },
  metaNumber: {
    fontSize: 15,
    fontWeight: '800',
    color: '#17191D',
  },
  metaLabel: {
    fontSize: 12,
    color: '#717784',
  },
});
