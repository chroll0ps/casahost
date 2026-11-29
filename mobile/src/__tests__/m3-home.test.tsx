/**
 * CASAHOST Owner Mobile — M3 Home / Dashboard Tests (M3-H1 to M3-H5)
 */

import React from 'react';
import { render, waitFor, fireEvent } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DashboardScreen } from '../screens/home/DashboardScreen';
import { useAuthStore } from '../auth/auth-store';
import { useAppStore } from '../state/app-store';
import { apiClient } from '../api/client';
import { OwnerPropertyDto } from '../types/property';
import { OwnerRoomDto } from '../types/room';
import { OwnerDeviceDto } from '../types/device';
import { SceneSummaryDto } from '../types/scene';
import { connectivityService } from '../network/connectivity';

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

describe('M3 Home / Dashboard Tests (M3-H1 to M3-H5)', () => {
  const mockGet = apiClient.get as jest.Mock;
  const mockPost = apiClient.post as jest.Mock;
  let testQueryClient: QueryClient;

  beforeEach(() => {
    jest.clearAllMocks();
    useAppStore.getState().resetState();

    useAuthStore.setState({
      sessionState: 'UNLOCKED',
      user: {
        id: 10,
        email: 'alexander@casahost.com',
        firstName: 'Alexander',
        lastName: 'Wright',
        role: 'OWNER',
      },
    });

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

  it('M3-H1: authenticated Owner -> renders real Home data with Owner greeting and active property', async () => {
    const mockProperties: OwnerPropertyDto[] = [
      {
        id: 1,
        name: 'Villa Casablanca',
        city: 'Casablanca',
        country: 'Morocco',
        status: 'ACTIVE',
      },
    ];
    const mockRooms: OwnerRoomDto[] = [
      { id: 101, propertyId: 1, name: 'Living Room', type: 'LIVING_ROOM' },
      { id: 102, propertyId: 1, name: 'Master Bedroom', type: 'BEDROOM' },
    ];
    const mockDevices: OwnerDeviceDto[] = [
      {
        id: 201,
        deviceKey: 'dev-light-1',
        displayName: 'Living Room Light',
        deviceType: 'LIGHT',
        propertyId: 1,
        roomId: 101,
        roomName: 'Living Room',
        configurationStatus: 'CONFIGURED',
        operationalState: 'ONLINE',
        technicalCapabilities: ['TURN_ON', 'TURN_OFF', 'SET_BRIGHTNESS'],
        canView: true,
        canControl: true,
        allowedCommands: ['TURN_ON'],
        statePayload: JSON.stringify({ state: 'ON', brightness: 80 }),
      },
    ];

    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve(mockProperties);
      if (url.includes('/rooms')) return Promise.resolve(mockRooms);
      if (url.includes('/devices')) return Promise.resolve(mockDevices);
      if (url.includes('/scenes')) return Promise.resolve([]);
      return Promise.resolve([]);
    });

    const { getByText, findByText, findAllByText } = await renderDashboard();

    // 1. Verify authentic user greeting
    expect(getByText('Hi, Alexander')).toBeTruthy();

    // 2. Verify active property is derived and displayed
    expect(await findByText('Villa Casablanca')).toBeTruthy();

    // 3. Verify room filter chips from backend
    const livingRooms = await findAllByText('Living Room');
    expect(livingRooms.length).toBeGreaterThan(0);
    expect(await findByText('Master Bedroom')).toBeTruthy();
  });

  it('ACT-M4-01: Dashboard View All opens the canonical Activity route', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve([
        { id: 1, name: 'Test property', status: 'ACTIVE' },
      ]);
      if (url === '/api/owner/properties/1/activity') return Promise.resolve({
        items: [], hasMore: false, nextCursor: null,
      });
      return Promise.resolve([]);
    });

    const screen = await renderDashboard();
    const viewAll = await screen.findByLabelText('View all activity');
    await fireEvent.press(viewAll);

    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('Activity');
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('M3-H2: 0 properties -> legitimate empty Home state', async () => {
    mockGet.mockResolvedValueOnce([]); // 0 properties

    const { queryByText } = await renderDashboard();

    // With 0 properties, room chips and hero card do not appear
    await waitFor(() => {
      expect(queryByText('Villa Casablanca')).toBeNull();
      expect(useAppStore.getState().selectedPropertyId).toBeNull();
    });
  });

  it('M3-H3: Quick Action labels -> derived from actual backend Scenes', async () => {
    const mockProperties: OwnerPropertyDto[] = [
      { id: 1, name: 'Villa Oasis', status: 'ACTIVE' },
    ];
    const mockScenes: SceneSummaryDto[] = [
      { id: 501, propertyId: 1, name: 'Sunset Ambiance', active: true },
      { id: 502, propertyId: 1, name: 'Cinema Night', active: true },
    ];

    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve(mockProperties);
      if (url.includes('/scenes')) return Promise.resolve(mockScenes);
      return Promise.resolve([]);
    });

    mockPost.mockResolvedValueOnce({ id: 99, sceneId: 501, status: 'COMPLETED' });

    const { getByLabelText, findAllByText } = await renderDashboard();

    // Dynamic scene names from backend
    const sunsetElements = await findAllByText('Sunset Ambiance');
    const cinemaElements = await findAllByText('Cinema Night');
    expect(sunsetElements.length).toBeGreaterThan(0);
    expect(cinemaElements.length).toBeGreaterThan(0);

    // Tap quick action executes scene via backend endpoint
    const sunsetBtn = getByLabelText('Sunset Ambiance');
    fireEvent.press(sunsetBtn);
    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith(
        '/api/owner/scenes/501/execute',
        undefined,
        expect.objectContaining({
          headers: expect.objectContaining({ 'Idempotency-Key': expect.any(String) }),
        })
      );
    });
  });

  it('M3-H4: no Energy, weather, camera or synthetic security analytics widgets', async () => {
    mockGet.mockImplementation(() => Promise.resolve([]));

    const { queryByText } = await renderDashboard();

    // Explicit check against forbidden generic / mock widgets
    expect(queryByText('Energy Usage')).toBeNull();
    expect(queryByText('kWh')).toBeNull();
    expect(queryByText('Energy Savings')).toBeNull();
    expect(queryByText('Weather Forecast')).toBeNull();
    expect(queryByText('Security Score')).toBeNull();
    expect(queryByText('Camera Feeds')).toBeNull();
  });

  it('M3-H5: controller SSE never connects on Home screen', async () => {
    mockGet.mockImplementation(() => Promise.resolve([]));

    await renderDashboard();

    // Verify no call was ever made to /api/owner/realtime/stream
    const getCalls = mockGet.mock.calls.map((c) => c[0]);
    expect(getCalls.some((url: string) => url.includes('/realtime/stream'))).toBe(false);
  });

  it('M3-H6: Home brightness surface renders authoritative state without an implicit command on render', async () => {
    const mockProperties: OwnerPropertyDto[] = [
      { id: 1, name: 'Villa Casablanca', status: 'ACTIVE' },
    ];
    const mockDevices: OwnerDeviceDto[] = [
      {
        id: 201,
        deviceKey: 'dev-light-1',
        displayName: 'Living Room Light',
        deviceType: 'LIGHT',
        propertyId: 1,
        configurationStatus: 'CONFIGURED',
        operationalState: 'ONLINE',
        technicalCapabilities: ['TURN_ON', 'TURN_OFF', 'SET_BRIGHTNESS'],
        canView: true,
        canControl: true,
        allowedCommands: ['SET_BRIGHTNESS'],
        statePayload: JSON.stringify({ state: 'ON', brightness: 85 }),
      },
    ];

    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve(mockProperties);
      if (url.includes('/devices')) return Promise.resolve(mockDevices);
      return Promise.resolve([]);
    });

    const { findAllByText } = await renderDashboard();

    // 1. Authoritative brightness displayed
    const brightnessMatches = await findAllByText('85%');
    expect(brightnessMatches.length).toBeGreaterThan(0);

    // 2. Rendering alone must not dispatch a physical command.
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('M3-H7: no LIGHT device -> no fake lighting telemetry/status', async () => {
    const mockProperties: OwnerPropertyDto[] = [
      { id: 1, name: 'Villa Casablanca', status: 'ACTIVE' },
    ];
    // Devices without any LIGHT
    const mockDevices: OwnerDeviceDto[] = [
      {
        id: 301,
        deviceKey: 'dev-lock-1',
        displayName: 'Front Door Lock',
        deviceType: 'LOCK',
        propertyId: 1,
        configurationStatus: 'CONFIGURED',
        operationalState: 'ONLINE',
        technicalCapabilities: ['LOCK', 'UNLOCK'],
        canView: true,
        canControl: true,
        allowedCommands: ['LOCK'],
        statePayload: JSON.stringify({ state: 'LOCKED' }),
      },
    ];

    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve(mockProperties);
      if (url.includes('/devices')) return Promise.resolve(mockDevices);
      return Promise.resolve([]);
    });

    const { findByText, queryByText } = await renderDashboard();

    // Truthful fallback: no fake device name or fake connection
    expect(await findByText('No lighting device configured')).toBeTruthy();
    expect(await findByText('Not configured / Unavailable')).toBeTruthy();

    // Truthful fallback: brightness is '—' (not 70% or 75%)
    expect(await findByText('—')).toBeTruthy();
    expect(queryByText('70%')).toBeNull();
    expect(queryByText('75%')).toBeNull();
  });

  it('M3-H8: Scene execute offline -> request not queued, reconnect does not execute scene automatically', async () => {
    const mockProperties: OwnerPropertyDto[] = [
      { id: 1, name: 'Villa Casablanca', status: 'ACTIVE' },
    ];
    const mockScenes: SceneSummaryDto[] = [
      { id: 501, propertyId: 1, name: 'Sunset Ambiance', active: true },
    ];

    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve(mockProperties);
      if (url.includes('/scenes')) return Promise.resolve(mockScenes);
      return Promise.resolve([]);
    });

    // Mock connectivity to report offline
    const checkConnSpy = jest
      .spyOn(connectivityService, 'checkConnectivity')
      .mockResolvedValue(false);

    const { findByLabelText, findByText } = await renderDashboard();

    const sunsetBtn = await findByLabelText('Sunset Ambiance');
    fireEvent.press(sunsetBtn);

    // Verify immediately failed: no POST was made to backend
    await waitFor(() => {
      expect(mockPost).not.toHaveBeenCalled();
    });

    // Verify error banner is shown
    expect(
      await findByText('Device is offline. Scene execution cancelled for physical safety.')
    ).toBeTruthy();

    // Simulate reconnection: connectivity becomes online
    checkConnSpy.mockResolvedValue(true);

    // Wait a bit to ensure reconnect does NOT automatically trigger execution
    await new Promise((r) => setTimeout(r, 100));
    expect(mockPost).not.toHaveBeenCalled();

    checkConnSpy.mockRestore();
  });

  it('M3-H9: No LIGHT device -> no Online/Offline status rendered, truthful Not configured / Unavailable treatment', async () => {
    const mockProperties: OwnerPropertyDto[] = [
      { id: 1, name: 'Villa Casablanca', status: 'ACTIVE' },
    ];
    // Property with zero LIGHT devices
    const mockDevices: OwnerDeviceDto[] = [
      {
        id: 88,
        deviceKey: 'hvac1',
        displayName: 'Master AC',
        deviceType: 'HVAC',
        propertyId: 1,
        configurationStatus: 'CONFIGURED',
        operationalState: 'ONLINE',
        technicalCapabilities: [],
        canView: true,
        canControl: true,
        allowedCommands: [],
      },
    ];

    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve(mockProperties);
      if (url.includes('/devices')) return Promise.resolve(mockDevices);
      return Promise.resolve([]);
    });

    const { findByText, queryByText } = await renderDashboard();

    // 1. Truthful Title
    expect(await findByText('No lighting device configured')).toBeTruthy();

    // 2. Truthful State
    expect(await findByText('Not configured / Unavailable')).toBeTruthy();

    // 3. Truthful Brightness
    expect(await findByText('—')).toBeTruthy();

    // 4. No fake Online/Offline/Disconnected connectivity status
    expect(queryByText('Offline')).toBeNull();
    expect(queryByText('Online')).toBeNull();
    expect(queryByText('Disconnected')).toBeNull();
  });

  it('M3-H10: Multiple LIGHT devices -> deterministic alphabetical displayName sorting, not API array order', async () => {
    const mockProperties: OwnerPropertyDto[] = [
      { id: 1, name: 'Villa Casablanca', status: 'ACTIVE' },
    ];
    // Array order has Zebra Table Lamp first, Ceiling Chandelier second
    const mockDevices: OwnerDeviceDto[] = [
      {
        id: 20,
        deviceKey: 'z-light',
        displayName: 'Zebra Table Lamp',
        deviceType: 'LIGHT',
        propertyId: 1,
        configurationStatus: 'CONFIGURED',
        operationalState: 'ONLINE',
        technicalCapabilities: ['DIM'],
        canView: true,
        canControl: true,
        allowedCommands: [],
        statePayload: JSON.stringify({ isOn: false }),
      },
      {
        id: 10,
        deviceKey: 'c-light',
        displayName: 'Ceiling Chandelier',
        deviceType: 'LIGHT',
        propertyId: 1,
        configurationStatus: 'CONFIGURED',
        operationalState: 'ONLINE',
        technicalCapabilities: ['DIM'],
        canView: true,
        canControl: true,
        allowedCommands: [],
        statePayload: JSON.stringify({ brightness: 85, isOn: true }),
      },
    ];

    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve(mockProperties);
      if (url.includes('/devices')) return Promise.resolve(mockDevices);
      return Promise.resolve([]);
    });

    const { findAllByText, queryByText } = await renderDashboard();

    // Must select 'Ceiling Chandelier' (alphabetically first), NOT 'Zebra Table Lamp' (which was first in API array)
    const chandelierElements = await findAllByText('Ceiling Chandelier');
    expect(chandelierElements.length).toBe(2); // 1 in Hero Card, 1 in My Devices list

    const zebraElements = await findAllByText('Zebra Table Lamp');
    expect(zebraElements.length).toBe(1); // Only in My Devices list, NOT in Hero Card!

    // Featured Hero brightness is 85% from Ceiling Chandelier
    const brightnessElements = await findAllByText('85%');
    expect(brightnessElements.length).toBe(2); // 1 in Hero Card, 1 in My Devices list
    // If Zebra Table Lamp had been selected, brightness would be '—' because Zebra has no brightness
    expect(queryByText('—')).toBeNull();
  });
});
