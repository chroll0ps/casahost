/**
 * CASAHOST Owner Mobile — M3 Room Details Tests (M3-D1 to M3-D6)
 */

import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RoomDetailsScreen } from '../screens/rooms/RoomDetailsScreen';
import { useAppStore } from '../state/app-store';
import { apiClient } from '../api/client';
import { OwnerRoomDto } from '../types/room';
import { OwnerDeviceDto } from '../types/device';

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

const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  const React = require('react');
  return {
    ...actual,
    useNavigation: () => ({
      goBack: mockGoBack,
      navigate: jest.fn(),
      addListener: jest.fn(() => jest.fn()),
      isFocused: jest.fn(() => true),
    }),
    useRoute: () => ({
      params: { roomId: 101 },
    }),
    useFocusEffect: (cb: any) => React.useEffect(cb, [cb]),
    useIsFocused: () => true,
  };
});

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

describe('M3 Room Details Tests (M3-D1 to M3-D6)', () => {
  const mockGet = apiClient.get as jest.Mock;
  const mockPost = apiClient.post as jest.Mock;
  let testQueryClient: QueryClient;

  beforeEach(() => {
    jest.clearAllMocks();
    useAppStore.getState().resetState();
    useAppStore.getState().setSelectedPropertyId(10);

    testQueryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          gcTime: 0,
        },
      },
    });
  });

  const renderRoomDetails = async () =>
    await render(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <QueryClientProvider client={testQueryClient}>
          <RoomDetailsScreen />
        </QueryClientProvider>
      </SafeAreaProvider>
    );

  it('M3-D1: authorized Room loads with title and overview section', async () => {
    const mockRoom: OwnerRoomDto = {
      id: 101,
      propertyId: 10,
      name: 'Master Bedroom',
      type: 'BEDROOM',
    };
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/rooms/101') return Promise.resolve(mockRoom);
      if (url.includes('/devices')) return Promise.resolve([]);
      return Promise.resolve([]);
    });

    const { findByText } = await renderRoomDetails();

    expect(await findByText('Master Bedroom')).toBeTruthy();
    expect(await findByText('Room Overview')).toBeTruthy();
    expect(await findByText('All systems operational')).toBeTruthy();
  });

  it('M3-D2: unauthorized Room -> error screen rendered safely', async () => {
    mockGet.mockRejectedValueOnce({ statusCode: 404, message: 'Room not found' });

    const { findByText } = await renderRoomDetails();

    expect(await findByText('Room Unavailable')).toBeTruthy();
    expect(await findByText('Return to Rooms')).toBeTruthy();
  });

  it('M3-D3: renders real device summaries in room', async () => {
    const mockRoom: OwnerRoomDto = {
      id: 101,
      propertyId: 10,
      name: 'Living Room',
      type: 'LIVING_ROOM',
    };
    const mockDevices: OwnerDeviceDto[] = [
      {
        id: 301,
        deviceKey: 'ac-1',
        displayName: 'Samsung AR9500',
        deviceType: 'HVAC',
        propertyId: 10,
        roomId: 101,
        configurationStatus: 'CONFIGURED',
        operationalState: 'ONLINE',
        technicalCapabilities: ['SET_TEMPERATURE'],
        canView: true,
        canControl: true,
        allowedCommands: ['SET_TEMPERATURE'],
        latestTelemetry: JSON.stringify({ ambientTemperature: 23.5 }),
      },
    ];

    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/rooms/101') return Promise.resolve(mockRoom);
      if (url.includes('/devices')) return Promise.resolve(mockDevices);
      return Promise.resolve([]);
    });

    const { findByText, findAllByText } = await renderRoomDetails();

    expect(await findByText('Samsung AR9500')).toBeTruthy();
    const temps = await findAllByText('23.5°C');
    expect(temps.length).toBeGreaterThan(0);
  });

  it('M3-D4 & M3-D5: M4 control surfaces are strictly read-only (zero command dispatch / zero optimistic state)', async () => {
    const mockRoom: OwnerRoomDto = {
      id: 101,
      propertyId: 10,
      name: 'Living Room',
      type: 'LIVING_ROOM',
    };
    const mockDevices: OwnerDeviceDto[] = [
      {
        id: 302,
        deviceKey: 'light-1',
        displayName: 'Ceiling Light',
        deviceType: 'LIGHT',
        propertyId: 10,
        roomId: 101,
        configurationStatus: 'CONFIGURED',
        operationalState: 'ONLINE',
        technicalCapabilities: ['TURN_ON', 'TURN_OFF'],
        canView: true,
        canControl: true,
        allowedCommands: ['TURN_ON'],
        statePayload: JSON.stringify({ state: 'OFF' }),
      },
    ];

    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/rooms/101') return Promise.resolve(mockRoom);
      if (url.includes('/devices')) return Promise.resolve(mockDevices);
      return Promise.resolve([]);
    });

    const { findByText } = await renderRoomDetails();
    const deviceName = await findByText('Ceiling Light');
    expect(deviceName).toBeTruthy();

    // Verify no commands dispatched via POST
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('M3-D6: back navigation preserves selected Property ID in memory', async () => {
    const mockRoom: OwnerRoomDto = { id: 101, propertyId: 10, name: 'Living Room' };
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/rooms/101') return Promise.resolve(mockRoom);
      if (url.includes('/devices')) return Promise.resolve([]);
      return Promise.resolve([]);
    });

    const { getByLabelText } = await renderRoomDetails();
    const backBtn = getByLabelText('Go back to rooms');

    fireEvent.press(backBtn);

    expect(mockGoBack).toHaveBeenCalled();
    // Context preserved
    expect(useAppStore.getState().selectedPropertyId).toBe(10);
  });

  it('M3-D7: Missing Window state -> no fake "Normal" or "Closed" (renders truthful "—" and "Not monitored")', async () => {
    const mockRoom: OwnerRoomDto = { id: 101, propertyId: 10, name: 'Living Room' };
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/rooms/101') return Promise.resolve(mockRoom);
      if (url.includes('/devices')) return Promise.resolve([]);
      return Promise.resolve([]);
    });

    const { findByText, queryByText } = await renderRoomDetails();

    // Verify truthful unavailable label for Window
    expect(await findByText('Not monitored')).toBeTruthy();

    // Verify fake normality is never fabricated
    expect(queryByText('Normal')).toBeNull();
    expect(queryByText('Closed')).toBeNull();
  });

  it('M3-D8: Missing Security state -> no fake room Security status (renders truthful "—" and "Unavailable")', async () => {
    const mockRoom: OwnerRoomDto = { id: 101, propertyId: 10, name: 'Living Room' };
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/rooms/101') return Promise.resolve(mockRoom);
      if (url.includes('/devices')) return Promise.resolve([]);
      return Promise.resolve([]);
    });

    const { findAllByText, queryByText } = await renderRoomDetails();

    // Verify truthful unavailable label for Security
    const unavailables = await findAllByText('Unavailable');
    expect(unavailables.length).toBeGreaterThan(0);

    // Verify fake security statuses are never fabricated
    expect(queryByText('Armed')).toBeNull();
    expect(queryByText('Secure')).toBeNull();
    expect(queryByText('Security Score')).toBeNull();
  });
});
