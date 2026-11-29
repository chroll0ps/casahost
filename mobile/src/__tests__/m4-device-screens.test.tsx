/**
 * CASAHOST Owner Mobile — M4 Screens & Controls Integration Tests
 */

import React from 'react';
import { render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AllDevicesScreen } from '../screens/devices/AllDevicesScreen';
import { DeviceDetailsScreen } from '../screens/devices/DeviceDetailsScreen';
import { PropertyQuickControls } from '../components/devices/PropertyQuickControls';
import { apiClient } from '../api/client';
import { OwnerDeviceDto } from '../types/device';
import { deviceKeys } from '../state/device-keys';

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
let mockRouteParams: Record<string, any> = {};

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
    useRoute: () => ({
      params: mockRouteParams,
    }),
    useFocusEffect: (cb: any) => React.useEffect(cb, [cb]),
    useIsFocused: () => true,
  };
});

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

describe('M4 Screens & UI Controls Integration', () => {
  const mockGet = apiClient.get as jest.Mock;
  let testQueryClient: QueryClient;

  const mockDevices: OwnerDeviceDto[] = [
    {
      id: 201,
      deviceKey: 'DEV-AC-01',
      displayName: 'Living Room AC',
      deviceType: 'AIR_CONDITIONER',
      propertyId: 1,
      roomId: 10,
      roomName: 'Living Room',
      configurationStatus: 'CONFIGURED',
      operationalState: 'ONLINE',
      technicalCapabilities: ['POWER', 'TEMPERATURE', 'MODE', 'FAN_SPEED'],
      canView: true,
      canControl: true,
      allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_TEMPERATURE', 'SET_MODE', 'SET_FAN_SPEED'],
      statePayload: JSON.stringify({ power: true, temperature: 21.0, mode: 'COOL' }),
      latestTelemetry: JSON.stringify({ ambientTemperature: 22.0 }),
    },
    {
      id: 202,
      deviceKey: 'DEV-LIGHT-01',
      displayName: 'Ceiling Lamp',
      deviceType: 'LIGHT',
      propertyId: 1,
      roomId: 10,
      roomName: 'Living Room',
      configurationStatus: 'CONFIGURED',
      operationalState: 'ONLINE',
      technicalCapabilities: ['POWER', 'BRIGHTNESS'],
      canView: true,
      canControl: true,
      allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_BRIGHTNESS'],
      statePayload: JSON.stringify({ state: 'ON', brightness: 80 }),
      latestTelemetry: null,
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = {};

    testQueryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          gcTime: 0,
        },
      },
    });
  });

  const renderWithProviders = (ui: React.ReactElement) => {
    return render(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <QueryClientProvider client={testQueryClient}>{ui}</QueryClientProvider>
      </SafeAreaProvider>
    );
  };

  it('renders All Devices screen with compact rows and device count', async () => {
    mockGet.mockResolvedValue(mockDevices);

    renderWithProviders(<AllDevicesScreen />);

    await waitFor(() => {
      expect(screen.getByText('All Devices')).toBeTruthy();
      expect(screen.getByText('Living Room AC')).toBeTruthy();
      expect(screen.getByText('Ceiling Lamp')).toBeTruthy();
    }, { timeout: 4000 });
  });

  it('renders PropertyQuickControls with real per-device quick controls', async () => {
    renderWithProviders(
      <PropertyQuickControls devices={mockDevices} />
    );

    await waitFor(() => {
      expect(screen.getByText('Property Quick Controls')).toBeTruthy();
      expect(screen.getByText('Living Room AC')).toBeTruthy();
      expect(screen.getByText('Ceiling Lamp')).toBeTruthy();
    });
  });

  it('renders AC Device Details specialized view with temperature setpoint', async () => {
    mockRouteParams = { deviceId: 201 };
    mockGet.mockResolvedValue(mockDevices[0]);

    renderWithProviders(<DeviceDetailsScreen />);

    await waitFor(() => {
      const acTitles = screen.getAllByText('Living Room AC');
      expect(acTitles.length).toBeGreaterThan(0);
      expect(screen.getByText('Target Temperature')).toBeTruthy();
      expect(screen.getByText('Operational Mode')).toBeTruthy();
    });
  });

  it('renders Light Device Details specialized view with brightness controls', async () => {
    mockRouteParams = { deviceId: 202 };
    mockGet.mockResolvedValue(mockDevices[1]);

    renderWithProviders(<DeviceDetailsScreen />);

    await waitFor(() => {
      const lampTitles = screen.getAllByText('Ceiling Lamp');
      expect(lampTitles.length).toBeGreaterThan(0);
      expect(screen.getAllByText('Brightness').length).toBeGreaterThan(0);
      const percentElements = screen.getAllByText('80%');
      expect(percentElements.length).toBeGreaterThan(0);
    });
  });

  it('renders device detail from a warm list cache while REST enrichment is still pending', async () => {
    mockRouteParams = { deviceId: 202 };
    testQueryClient.setQueryData(deviceKeys.byProperty(1), mockDevices);
    let resolveDetail!: (device: OwnerDeviceDto) => void;
    mockGet.mockImplementation(() => new Promise((resolve) => { resolveDetail = resolve; }));

    const warmDetail = await renderWithProviders(<DeviceDetailsScreen />);

    expect(screen.getAllByText('Ceiling Lamp').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Brightness').length).toBeGreaterThan(0);
    expect(mockGet).toHaveBeenCalledWith('/api/owner/devices/202');
    resolveDetail(mockDevices[1]);
    await waitFor(() => expect(screen.getAllByText('80%').length).toBeGreaterThan(0));
    warmDetail.unmount();
  });

  it('reuses the property-scoped device cache on a second All Devices visit', async () => {
    mockRouteParams = { propertyId: 1 };
    mockGet.mockResolvedValue(mockDevices);

    const firstVisit = await renderWithProviders(<AllDevicesScreen />);
    await waitFor(() => expect(screen.getByText('Ceiling Lamp')).toBeTruthy());
    firstVisit.unmount();

    const secondVisit = await renderWithProviders(<AllDevicesScreen />);
    expect(screen.getByText('Ceiling Lamp')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGet).toHaveBeenCalledWith('/api/owner/properties/1/devices');
    expect(mockGet).not.toHaveBeenCalledWith('/api/owner/devices');
    secondVisit.unmount();
  });
});
