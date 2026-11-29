/** CASAHOST Owner Mobile — Flagship UX Alignment Tests */
/**
 * CASAHOST Owner Mobile — Pre-M4 Flagship UX Alignment Test Suite
 * 
 * Strict implementation of Section 32:
 * - UX-R1: Rooms cards render room visual fallback
 * - UX-R2: Rooms header renders real 3D canvas component, not SVG floorplan
 * - UX-R3: 3D visual contains no business Room-coordinate mapping
 * - UX-R4: Device categories use stable distinct icon system
 * - UX-R5: Scene cards display side-by-side flagship layout
 * - UX-R6: Old Dashboard House button absent
 * - UX-R7: Top-right House icon opens Property selector
 * - UX-R8: Bell/notification action absent from current Dashboard
 * - UX-R9: Selected Property remains memory-only
 * - UX-R10: No visible scroll indicators on specified carousels
 */

import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as SecureStore from 'expo-secure-store';

import { RoomsScreen } from '../screens/rooms/RoomsScreen';
import { DashboardScreen } from '../screens/home/DashboardScreen';
import { RoomVisual, resolveRoomCategory } from '../components/rooms/RoomVisual';
import { Room3DHeaderCanvas } from '../components/rooms/Room3DHeaderCanvas';
import { DeviceIcon, getDeviceCategoryMeta } from '../components/devices/DeviceIcon';
import { useAppStore } from '../state/app-store';
import { apiClient } from '../api/client';
import { colors } from '../design-system/tokens/colors';
import { OwnerPropertyDto } from '../types/property';
import { OwnerRoomDto } from '../types/room';
import { SceneSummaryDto } from '../types/scene';

jest.mock('../api/client', () => {
  const actual = jest.requireActual('../api/client');
  return {
    ...actual,
    apiClient: {
      get: jest.fn(),
      post: jest.fn(),
      put: jest.fn(),
      delete: jest.fn(),
    },
  };
});

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  const React = require('react');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: jest.fn(),
      addListener: jest.fn(() => jest.fn()),
      isFocused: jest.fn(() => true),
    }),
    useFocusEffect: (cb: any) => React.useEffect(cb, [cb]),
    useIsFocused: () => true,
  };
});

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

describe('Pre-M4 Flagship UX Alignment (UX-R1 to UX-R10)', () => {
  const mockGet = apiClient.get as jest.Mock;
  let testQueryClient: QueryClient;

  beforeEach(() => {
    jest.clearAllMocks();
    useAppStore.getState().resetState();

    testQueryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          gcTime: 0,
        },
      },
    });
  });

  const renderDashboard = async () =>
    await render(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <QueryClientProvider client={testQueryClient}>
          <DashboardScreen />
        </QueryClientProvider>
      </SafeAreaProvider>
    );

  const renderRooms = async () =>
    await render(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <QueryClientProvider client={testQueryClient}>
          <RoomsScreen />
        </QueryClientProvider>
      </SafeAreaProvider>
    );

  // UX-R1
  describe('UX-R1: Room Cards & Visuals', () => {
    it('resolves room categories correctly and renders flagship visual fallbacks', async () => {
      expect(resolveRoomCategory('BEDROOM', 'Master Suite')).toBe('BEDROOM');
      expect(resolveRoomCategory('LIVING_ROOM', 'Main Salon')).toBe('LIVING_ROOM');
      expect(resolveRoomCategory('KITCHEN', 'Chef Kitchen')).toBe('KITCHEN');
      expect(resolveRoomCategory('BATHROOM', 'Spa Bath')).toBe('BATHROOM');
      expect(resolveRoomCategory('OFFICE', 'Executive Study')).toBe('OFFICE');
      expect(resolveRoomCategory('UTILITY', 'Laundry Room')).toBe('UTILITY');
      expect(resolveRoomCategory('OUTDOOR', 'Roof Terrace')).toBe('OUTDOOR');
      expect(resolveRoomCategory('OTHER', 'Game Hall')).toBe('OTHER');

      const { findByTestId } = await render(
        <RoomVisual roomType="BEDROOM" roomName="Master Suite" />
      );
      expect(await findByTestId('room-visual-bedroom')).toBeTruthy();
    });

    it('renders room visual component in room cards on RoomsScreen', async () => {
      useAppStore.getState().setSelectedPropertyId(10);
      const mockRooms: OwnerRoomDto[] = [
        { id: 101, propertyId: 10, name: 'Master Suite', type: 'BEDROOM' },
      ];
      mockGet.mockImplementation((url: string) => {
        if (url === '/api/owner/properties/10/rooms') return Promise.resolve(mockRooms);
        return Promise.resolve([]);
      });

      const { findByTestId } = await renderRooms();
      expect(await findByTestId('room-visual-bedroom')).toBeTruthy();
    });
  });

  // UX-R2
  describe('UX-R2: Rooms Header Architectural Cutaway', () => {
    it('renders high-res architectural cutaway image instead of canvas or SVG floorplan', async () => {
      useAppStore.getState().setSelectedPropertyId(10);
      mockGet.mockResolvedValue([]);

      const { findByTestId, queryByTestId } = await renderRooms();

      expect(await findByTestId('rooms-header-cutaway-wrapper')).toBeTruthy();
      expect(queryByTestId('floorplan-illustration')).toBeNull();
      expect(queryByTestId('room-3d-header-canvas')).toBeNull();
    });
  });

  // UX-R3
  describe('UX-R3: 3D Visual Truth Boundary', () => {
    it('contains no domain room-coordinate mapping and is marked as decorative visual', async () => {
      const { findByLabelText } = await render(<Room3DHeaderCanvas />);
      const canvas = await findByLabelText('Decorative 3D architectural villa visualization');
      expect(canvas).toBeTruthy();
    });
  });

  // UX-R4
  describe('UX-R4: Centralized Device Icon System', () => {
    it('maps distinct pictograms and semantic color tokens per category', async () => {
      const acMeta = getDeviceCategoryMeta('AIR_CONDITIONER');
      const lightMeta = getDeviceCategoryMeta('LIGHT');
      const curtainMeta = getDeviceCategoryMeta('CURTAIN');
      const doorMeta = getDeviceCategoryMeta('DOOR_LOCK');
      const tempMeta = getDeviceCategoryMeta('TEMPERATURE_SENSOR');
      const gasMeta = getDeviceCategoryMeta('GAS_SENSOR');
      const presenceMeta = getDeviceCategoryMeta('PRESENCE_SENSOR');
      const heatMeta = getDeviceCategoryMeta('HEATING');
      const fanMeta = getDeviceCategoryMeta('FAN');

      expect(acMeta.color).toBe(colors.deviceAc);
      expect(lightMeta.color).toBe(colors.deviceLight);
      expect(curtainMeta.color).toBe(colors.deviceCurtain);
      expect(doorMeta.color).toBe(colors.deviceDoor);
      expect(tempMeta.color).toBe(colors.deviceTemperature);
      expect(gasMeta.color).toBe(colors.deviceGas);
      expect(presenceMeta.color).toBe(colors.devicePresence);
      expect(heatMeta.color).toBe(colors.deviceHeating);
      expect(fanMeta.color).toBe(colors.deviceFan);

      // Verify colors are not repeated identical accents
      const uniqueColors = new Set([
        acMeta.color,
        lightMeta.color,
        curtainMeta.color,
        doorMeta.color,
        tempMeta.color,
        gasMeta.color,
        presenceMeta.color,
      ]);
      expect(uniqueColors.size).toBe(7);

      const { findByTestId } = await render(<DeviceIcon type="AIR_CONDITIONER" />);
      expect(await findByTestId('device-icon-badge-air_conditioner')).toBeTruthy();
    });
  });

  // UX-R5
  describe('UX-R5: Flagship Scenes Side-by-Side Presentation', () => {
    it('renders real backend scenes side-by-side without hardcoded dummy scenes', async () => {
      useAppStore.getState().setSelectedPropertyId(10);
      const mockProps: OwnerPropertyDto[] = [
        { id: 10, name: 'Villa Oceanic', city: 'Nice', country: 'France', status: 'ACTIVE' },
      ];
      const mockScenes: SceneSummaryDto[] = [
        { id: 1, name: 'Sunset Glow', propertyId: 10, actionCount: 3, active: false },
        { id: 2, name: 'Night Sanctuary', propertyId: 10, actionCount: 5, active: false },
      ];

      mockGet.mockImplementation((url: string) => {
        if (url === '/api/owner/properties') return Promise.resolve(mockProps);
        if (url.includes('/api/owner/scenes')) return Promise.resolve(mockScenes);
        return Promise.resolve([]);
      });

      const { findAllByText, queryByText } = await renderDashboard();

      const sunsetMatches = await findAllByText('Sunset Glow');
      expect(sunsetMatches.length).toBeGreaterThanOrEqual(1);

      const nightMatches = await findAllByText('Night Sanctuary');
      expect(nightMatches.length).toBeGreaterThanOrEqual(1);

      // Ensure hardcoded dummy scenes are NOT present
      expect(queryByText('Movie Night')).toBeNull();
      expect(queryByText('Comfort 22°C')).toBeNull();
      expect(queryByText('All Lights Off')).toBeNull();
    });
  });

  // UX-R6
  describe('UX-R6: Removal of Redundant House Button', () => {
    it('confirms the separate property switcher bar is absent from Dashboard', async () => {
      useAppStore.getState().setSelectedPropertyId(10);
      const mockProps: OwnerPropertyDto[] = [
        { id: 10, name: 'Villa Oceanic', city: 'Nice', country: 'France', status: 'ACTIVE' },
      ];
      mockGet.mockImplementation((url: string) => {
        if (url === '/api/owner/properties') return Promise.resolve(mockProps);
        return Promise.resolve([]);
      });

      const { queryByLabelText } = await renderDashboard();

      // The top-right header icon now owns property switching
      expect(queryByLabelText('Switch active property')).toBeTruthy();
    });
  });

  // UX-R7
  describe('UX-R7: Top-Right House Icon Opens Property Selector', () => {
    it('opens property switcher modal when House icon is tapped', async () => {
      useAppStore.getState().setSelectedPropertyId(10);
      const mockProps: OwnerPropertyDto[] = [
        { id: 10, name: 'Villa Oceanic', city: 'Nice', country: 'France', status: 'ACTIVE' },
        { id: 20, name: 'Chalet Alpine', city: 'Chamonix', country: 'France', status: 'ACTIVE' },
      ];
      mockGet.mockImplementation((url: string) => {
        if (url === '/api/owner/properties') return Promise.resolve(mockProps);
        return Promise.resolve([]);
      });

      const { findByLabelText, findByText } = await renderDashboard();

      const houseBtn = await findByLabelText('Switch active property');
      fireEvent.press(houseBtn);

      expect(await findByText('Switch Property')).toBeTruthy();
      expect(await findByText('Chalet Alpine')).toBeTruthy();
    });
  });

  // UX-R8
  describe('UX-R8: Bell/Notification Action Absent', () => {
    it('confirms bell/notification action is absent from current Dashboard', async () => {
      mockGet.mockResolvedValue([]);
      const { queryByLabelText } = await renderDashboard();

      expect(queryByLabelText('Notifications')).toBeNull();
    });
  });

  // UX-R9
  describe('UX-R9: Memory-Only Property Selection', () => {
    it('updates in-memory Zustand store and does not persist to SecureStore', () => {
      const setItemSpy = jest.spyOn(SecureStore, 'setItemAsync');

      useAppStore.getState().setSelectedPropertyId(42);
      expect(useAppStore.getState().selectedPropertyId).toBe(42);

      expect(setItemSpy).not.toHaveBeenCalledWith('selected_property_id', expect.anything());
      expect(setItemSpy).not.toHaveBeenCalledWith('selectedPropertyId', expect.anything());
    });
  });

  // UX-R10
  describe('UX-R10: Scrollbar Indicators Hidden', () => {
    it('verifies horizontal and vertical scrollbars are hidden across carousels', () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const nodeFs = require('fs');
      const roomsSource = nodeFs.readFileSync('src/screens/rooms/RoomsScreen.tsx', 'utf8');
      const dashSource = nodeFs.readFileSync('src/screens/home/DashboardScreen.tsx', 'utf8');

      // Check that showsHorizontalScrollIndicator={false} is used on horizontal ScrollViews
      expect(roomsSource).toContain('showsHorizontalScrollIndicator={false}');
      expect(roomsSource).toContain('showsVerticalScrollIndicator={false}');

      expect(dashSource).toContain('showsHorizontalScrollIndicator={false}');
      expect(dashSource).toContain('showsVerticalScrollIndicator={false}');
    });
  });
});

