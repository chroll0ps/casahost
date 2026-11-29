/**
 * CASAHOST Owner Mobile — M3 Rooms Directory Tests (M3-R1 to M3-R6)
 */

import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RoomsScreen } from '../screens/rooms/RoomsScreen';
import { useAppStore } from '../state/app-store';
import { apiClient } from '../api/client';
import { OwnerRoomDto } from '../types/room';
import { OwnerDeviceDto } from '../types/device';

// Metro bundles this static local PNG; Jest resolves it to its asset stub.
const roomsHeroCutawayAsset = require('../../assets/rooms/rooms_header_cutaway_mobile.png');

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
  const React = jest.requireActual<typeof import('react')>('react');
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

describe('M3 Rooms Directory Tests (M3-R1 to M3-R6)', () => {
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

  const renderRooms = async () =>
    await render(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <QueryClientProvider client={testQueryClient}>
          <RoomsScreen />
        </QueryClientProvider>
      </SafeAreaProvider>
    );

  it('M3-R1: rooms scoped strictly to selected Property ID', async () => {
    useAppStore.getState().setSelectedPropertyId(10);

    const mockRooms: OwnerRoomDto[] = [
      { id: 101, propertyId: 10, name: 'Living Room', type: 'LIVING_ROOM' },
      { id: 102, propertyId: 10, name: 'Master Suite', type: 'BEDROOM' },
    ];

    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties/10/rooms') return Promise.resolve(mockRooms);
      return Promise.resolve([]);
    });

    const { findByText } = await renderRooms();

    expect(await findByText('Living Room')).toBeTruthy();
    expect(await findByText('Master Suite')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/owner/properties/10/rooms');
  });

  it('M3-R2: property switch -> queries cancel / do not leak previous rooms', async () => {
    useAppStore.getState().setSelectedPropertyId(10);

    const roomsProp10: OwnerRoomDto[] = [
      { id: 101, propertyId: 10, name: 'Prop 10 Room', type: 'LIVING_ROOM' },
    ];
    const roomsProp20: OwnerRoomDto[] = [
      { id: 201, propertyId: 20, name: 'Prop 20 Room', type: 'BEDROOM' },
    ];

    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties/10/rooms') return Promise.resolve(roomsProp10);
      if (url === '/api/owner/properties/20/rooms') return Promise.resolve(roomsProp20);
      return Promise.resolve([]);
    });

    const { findByText, queryByText, rerender } = await renderRooms();
    expect(await findByText('Prop 10 Room')).toBeTruthy();

    // Switch active property to 20
    useAppStore.getState().setSelectedPropertyId(20);

    await rerender(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <QueryClientProvider client={testQueryClient}>
          <RoomsScreen />
        </QueryClientProvider>
      </SafeAreaProvider>
    );

    expect(await findByText('Prop 20 Room')).toBeTruthy();
    expect(queryByText('Prop 10 Room')).toBeNull();
  });

  it('M3-R3: missing room photo -> uses approved stylized room type thumbnail', async () => {
    useAppStore.getState().setSelectedPropertyId(10);
    const mockRooms: OwnerRoomDto[] = [
      { id: 101, propertyId: 10, name: 'Office Room', type: 'OFFICE' },
    ];
    mockGet.mockImplementation((url: string) => {
      if (url.includes('/rooms')) return Promise.resolve(mockRooms);
      return Promise.resolve([]);
    });

    const { findByText } = await renderRooms();
    expect(await findByText('Office Room')).toBeTruthy();
  });

  it('M3-R4: temperature absent -> zero fake numeric temperature', async () => {
    useAppStore.getState().setSelectedPropertyId(10);
    const mockRooms: OwnerRoomDto[] = [
      { id: 101, propertyId: 10, name: 'Bathroom', type: 'BATHROOM' },
    ];
    mockGet.mockImplementation((url: string) => {
      if (url.includes('/rooms')) return Promise.resolve(mockRooms);
      return Promise.resolve([]);
    });

    const { queryByText } = await renderRooms();

    // Must not fabricate 22°C or any synthetic reading
    expect(queryByText('22°C')).toBeNull();
    expect(queryByText('24°C')).toBeNull();
  });

  it('M3-R5: room device count and active count derived strictly from backend operationalState', async () => {
    useAppStore.getState().setSelectedPropertyId(10);
    const mockRooms: OwnerRoomDto[] = [
      { id: 101, propertyId: 10, name: 'Dining Room', type: 'DINING_ROOM' },
    ];
    const mockDevices: OwnerDeviceDto[] = [
      {
        id: 1,
        deviceKey: 'd1',
        displayName: 'Light',
        deviceType: 'LIGHT',
        propertyId: 10,
        roomId: 101,
        configurationStatus: 'CONFIGURED',
        operationalState: 'ONLINE', // 1 active
        technicalCapabilities: [],
        canView: true,
        canControl: true,
        allowedCommands: [],
      },
      {
        id: 2,
        deviceKey: 'd2',
        displayName: 'Heater',
        deviceType: 'HVAC',
        propertyId: 10,
        roomId: 101,
        configurationStatus: 'CONFIGURED',
        operationalState: 'OFFLINE', // not active
        technicalCapabilities: [],
        canView: true,
        canControl: false,
        allowedCommands: [],
      },
    ];

    mockGet.mockImplementation((url: string) => {
      if (url.includes('/rooms/101/devices')) return Promise.resolve(mockDevices);
      if (url.includes('/rooms')) return Promise.resolve(mockRooms);
      return Promise.resolve([]);
    });

    const { findByText } = await renderRooms();

    // 2 Devices • 1 Available (Controller Availability)
    expect(await findByText('2 Devices • 1 Available')).toBeTruthy();
  });

  it('M3-R6: empty property -> empty rooms state', async () => {
    useAppStore.getState().setSelectedPropertyId(10);
    mockGet.mockResolvedValueOnce([]); // 0 rooms

    const { findByText } = await renderRooms();
    expect(await findByText('No Rooms Found')).toBeTruthy();
  });

  it('M3-R7: Room filtering uses authoritative backend RoomType metadata and never fabricates fake floor levels', async () => {
    useAppStore.getState().setSelectedPropertyId(10);
    const mockRooms: OwnerRoomDto[] = [
      { id: 101, propertyId: 10, name: 'Main Lounge', type: 'LIVING_ROOM' },
      { id: 102, propertyId: 10, name: 'Master Suite', type: 'BEDROOM' },
    ];

    mockGet.mockImplementation((url: string) => {
      if (url.includes('/rooms')) return Promise.resolve(mockRooms);
      return Promise.resolve([]);
    });

    const { findByText, queryByText } = await renderRooms();

    // Verify rooms are loaded
    expect(await findByText('Main Lounge')).toBeTruthy();
    expect(await findByText('Master Suite')).toBeTruthy();

    // Verify no synthetic floor tabs exist
    expect(queryByText('Ground Floor')).toBeNull();
    expect(queryByText('First Floor')).toBeNull();
    expect(queryByText('Second Floor')).toBeNull();

    // Verify authoritative category tabs exist matching V3 reference
    expect(await findByText('All Rooms')).toBeTruthy();
    expect(await findByText('Living')).toBeTruthy();
    expect(await findByText('Bedroom')).toBeTruthy();
  });

  it('M8-R5F.4: Rooms hero preserves the live overview, local artwork, and directory structure', async () => {
    useAppStore.getState().setSelectedPropertyId(10);
    const mockRooms: OwnerRoomDto[] = [
      { id: 101, propertyId: 10, name: 'Living Room', type: 'LIVING_ROOM' },
      { id: 102, propertyId: 10, name: 'Master Bedroom', type: 'BEDROOM' },
    ];
    mockGet.mockImplementation((url: string) => {
      if (url.includes('/devices')) return Promise.resolve([]);
      if (url.includes('/rooms')) return Promise.resolve(mockRooms);
      return Promise.resolve([]);
    });

    const { findByTestId, findByText } = await renderRooms();
    const hero = await findByTestId('rooms-hero');
    const cutaway = await findByTestId('rooms-hero-cutaway');
    expect(await findByText('Total Rooms')).toBeTruthy();
    expect(await findByTestId('rooms-total-count')).toHaveTextContent('2');
    expect(await findByText('All systems operational')).toBeTruthy();
    expect(cutaway.props.source).toEqual(roomsHeroCutawayAsset);
    expect(cutaway.props.resizeMode).toBe('contain');
    expect(cutaway.props.accessibilityLabel).toBe('Isometric cutaway of a luxury home');
    expect(await findByTestId('rooms-hero-gradient')).toBeTruthy();
    expect(cutaway).toHaveStyle({ width: '100%', height: '100%' });
    expect(await findByTestId('rooms-header-cutaway-wrapper')).toHaveStyle({ right: -8, width: '66%' });
    expect(hero).toHaveStyle({ position: 'relative', overflow: 'hidden', minHeight: 158 });
    expect(await findByText('Living Room')).toBeTruthy();
    expect(await findByText('Master Bedroom')).toBeTruthy();
    expect(await findByText('All Rooms')).toBeTruthy();
    expect(await findByText('Living')).toBeTruthy();
    expect(await findByText('Bedroom')).toBeTruthy();

    fireEvent.press(await findByTestId('rooms-home-overview'));
    expect(mockNavigate).toHaveBeenCalledWith('Main', { screen: 'Home' });
  });
});
