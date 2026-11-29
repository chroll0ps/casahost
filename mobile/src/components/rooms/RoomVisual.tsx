/**
 * CASAHOST Owner Mobile — Flagship Room Visuals Component
 * 
 * Strict implementation of Sections 8 & 9 and User Directives:
 * - Real generated photorealistic luxury room photography for each room category:
 *   Living Room, Bedroom, Kitchen, Bathroom, Office, Outdoor, Utility.
 * - 100% asset consistency between Rooms Directory and Room Details screens.
 * - Clean fallback with local bundled luxury assets.
 * - Smooth Image rendering with rounded corners matching V3 card geometry.
 */

import React from 'react';
import { View, Image, StyleSheet, StyleProp, ViewStyle, ImageSourcePropType } from 'react-native';

export type RecognizedRoomCategory =
  | 'BEDROOM'
  | 'LIVING_ROOM'
  | 'KITCHEN'
  | 'BATHROOM'
  | 'OFFICE'
  | 'UTILITY'
  | 'OUTDOOR'
  | 'OTHER';

export interface RoomVisualProps {
  roomType?: string | null;
  roomName?: string | null;
  photoUrl?: string | null;
  width?: number | string;
  height?: number | string;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Resolves room type or name into a canonical luxury category.
 */
export function resolveRoomCategory(
  type?: string | null,
  name?: string | null
): RecognizedRoomCategory {
  const combined = `${type || ''} ${name || ''}`.toUpperCase().trim();

  if (
    combined.includes('BED') ||
    combined.includes('SUITE') ||
    combined.includes('CHAMBRE') ||
    combined.includes('DORM')
  ) {
    return 'BEDROOM';
  }
  if (
    combined.includes('LIV') ||
    combined.includes('SALON') ||
    combined.includes('LOUNGE') ||
    combined.includes('FAMILY')
  ) {
    return 'LIVING_ROOM';
  }
  if (
    combined.includes('KITCH') ||
    combined.includes('CUISINE') ||
    combined.includes('DIN') ||
    combined.includes('REPAS')
  ) {
    return 'KITCHEN';
  }
  if (
    combined.includes('BATH') ||
    combined.includes('DOUCHE') ||
    combined.includes('SPA') ||
    combined.includes('TOILET') ||
    combined.includes('WC')
  ) {
    return 'BATHROOM';
  }
  if (
    combined.includes('OFFICE') ||
    combined.includes('BUREAU') ||
    combined.includes('STUDY') ||
    combined.includes('WORK')
  ) {
    return 'OFFICE';
  }
  if (
    combined.includes('UTIL') ||
    combined.includes('LAUND') ||
    combined.includes('GARAGE') ||
    combined.includes('STORAGE') ||
    combined.includes('CELLAR') ||
    combined.includes('CAVE')
  ) {
    return 'UTILITY';
  }
  if (
    combined.includes('OUT') ||
    combined.includes('TERR') ||
    combined.includes('BALC') ||
    combined.includes('TERRACE') ||
    combined.includes('BALCONY') ||
    combined.includes('PATIO') ||
    combined.includes('GARDEN') ||
    combined.includes('POOL') ||
    combined.includes('DECK') ||
    combined.includes('EXTERIOR') ||
    combined.includes('OUTDOOR')
  ) {
    return 'OUTDOOR';
  }

  return 'OTHER';
}

/**
 * Centralized mapping of room categories to high-resolution generated luxury photos.
 * Reused identically across all screens for guaranteed asset consistency (Charter 9).
 */
export const ROOM_IMAGE_ASSETS: Record<RecognizedRoomCategory, ImageSourcePropType> = {
  LIVING_ROOM: require('../../../assets/rooms/room_living_room.png'),
  BEDROOM: require('../../../assets/rooms/room_bedroom.png'),
  KITCHEN: require('../../../assets/rooms/room_kitchen.png'),
  BATHROOM: require('../../../assets/rooms/room_bathroom.png'),
  OFFICE: require('../../../assets/rooms/room_office.png'),
  OUTDOOR: require('../../../assets/rooms/room_outdoor.png'),
  UTILITY: require('../../../assets/rooms/room_utility.png'),
  OTHER: require('../../../assets/rooms/room_living_room.png'),
};

export const RoomVisual: React.FC<RoomVisualProps> = ({
  roomType,
  roomName,
  photoUrl,
  width = 96,
  height = 74,
  borderRadius = 14,
  style,
  testID,
}) => {
  const category = resolveRoomCategory(roomType, roomName);

  const imageSource: ImageSourcePropType = photoUrl
    ? { uri: photoUrl }
    : ROOM_IMAGE_ASSETS[category];

  return (
    <View
      style={[
        styles.container,
        {
          width: width as any,
          height: height as any,
          borderRadius,
        },
        style,
      ]}
      testID={testID || `room-visual-${category.toLowerCase()}`}
      accessible={true}
      accessibilityRole="image"
      accessibilityLabel={`${roomName || category} luxury room view`}
    >
      <Image
        source={imageSource}
        style={[
          styles.image,
          { borderRadius },
        ]}
        resizeMode="cover"
      />
      {/* Subtle luxury ambient highlight border */}
      <View
        style={[
          styles.highlightBorder,
          { borderRadius },
        ]}
        pointerEvents="none"
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    position: 'relative',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  highlightBorder: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
});
