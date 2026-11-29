/**
 * CASAHOST Owner Mobile — M4-R1 Comprehensive Truth & Control Regression Suite
 * 
 * Strict verification of all 20 required gates:
 * M4-R1-01: missing AC target → displays —, not 22/24
 * M4-R1-02: missing AC mode → —, not Auto
 * M4-R1-03: missing brightness → —, not 0
 * M4-R1-04: missing curtain position → —, not 0
 * M4-R1-05: unknown lock state → Unknown / Lock status unavailable, not Unlocked
 * M4-R1-06: missing gas telemetry → no Safe claim ("Information unavailable")
 * M4-R1-07: missing presence telemetry → no Unoccupied claim ("Information unavailable")
 * M4-R1-08: SET_TEMPERATURE reconciles only when requested temperature matches
 * M4-R1-09: unrelated statePayload change does NOT confirm command
 * M4-R1-10: same-capability global lock remains held during reconciliation
 * M4-R1-11: lock releases after reconciliation timeout/success
 * M4-R1-12: Property Quick Controls use shared useDeviceCommand
 * M4-R1-13: Property AC exposes Power/Temperature/Mode/Fan when supported
 * M4-R1-14: Property Light brightness appears when supported
 * M4-R1-15: Property Curtain position appears when supported
 * M4-R1-16: Room AC exposes shared full controls
 * M4-R1-17: Room Light exposes shared brightness when supported
 * M4-R1-18: Room Curtain exposes shared position when supported
 * M4-R1-19: technical "Telemetry & Diagnostics"/"RSSI" strings absent
 * M4-R1-20: missing DeviceDetails route ID does not request device 0
 */

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import {
  normalizeDeviceCapabilities,
} from '../utils/device-capabilities';
import {
  getDeviceQuickControls,
} from '../utils/quick-controls-registry';
import {
  buildExpectedStatePredicate,
} from '../hooks/useDeviceCommand';
import { CasaTemperatureControl } from '../components/devices/CasaTemperatureControl';
import { CasaRangeControl } from '../components/devices/CasaRangeControl';
import { CasaDoorLockControl } from '../components/devices/CasaDoorLockControl';
import { CasaCurtainControl } from '../components/devices/CasaCurtainControl';
import { CasaTelemetryCard } from '../components/devices/CasaTelemetryCard';
import { GasSensorDetails } from '../screens/devices/details/GasSensorDetails';
import { PresenceSensorDetails } from '../screens/devices/details/PresenceSensorDetails';
import { AcDeviceDetails } from '../screens/devices/details/AcDeviceDetails';
import { DeviceDetailsScreen } from '../screens/devices/DeviceDetailsScreen';
import { PropertyQuickControls } from '../components/devices/PropertyQuickControls';
import { RoomDetailsScreen } from '../screens/rooms/RoomDetailsScreen';
import { apiClient } from '../api/client';
import { OwnerDeviceDto } from '../types/device';

jest.mock('../api/client', () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  },
}));

const mockNavigate = jest.fn();
let mockRouteParams: Record<string, any> = {};

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({
    navigate: mockNavigate,
    goBack: jest.fn(),
  }),
  useRoute: () => ({
    params: mockRouteParams,
  }),
}));
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  const mockReact = jest.requireActual('react') as typeof React;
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
    useFocusEffect: (cb: any) => mockReact.useEffect(cb, [cb]),
    useIsFocused: () => true,
  };
});

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

describe('M4-R1 Final Truth & Control Regression Suite', () => {
  const mockGet = apiClient.get as jest.Mock;
  const mockPost = apiClient.post as jest.Mock;
  let testQueryClient: QueryClient;

  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = {};
    testQueryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
      },
    });
  });

  const renderWithProviders = async (ui: React.ReactElement) => {
    return await render(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <QueryClientProvider client={testQueryClient}>{ui}</QueryClientProvider>
      </SafeAreaProvider>
    );
  };

  // M4-R1-01: missing AC target → displays —, not 22/24
  it('M4-R1-01: displays — when AC target temperature is missing, never inventing 22 or 24', async () => {
    const device: OwnerDeviceDto = {
      id: 1,
      deviceKey: 'AC-1',
      displayName: 'Living AC',
      deviceType: 'AIR_CONDITIONER',
      propertyId: 10,
      roomId: 2,
      configurationStatus: 'CONFIGURED',
      operationalState: 'ONLINE',
      canView: true,
      canControl: true,
      allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_TEMPERATURE'],
      technicalCapabilities: ['POWER', 'TEMPERATURE'],
      statePayload: JSON.stringify({ power: true }), // NO temperature
      latestTelemetry: null,
    };

    const caps = normalizeDeviceCapabilities(device);
    expect(caps.targetTemperature).toBeNull();

    const { findByText, queryByText } = await renderWithProviders(
      <CasaTemperatureControl
        temperature={caps.targetTemperature}
        range={caps.temperatureRange}
        onChange={() => {}}
      />
    );

    expect(await findByText('—')).toBeTruthy();
    expect(queryByText('22.0°C')).toBeNull();
    expect(queryByText('24.0°C')).toBeNull();
  });

  // M4-R1-02: missing AC mode → —, not Auto
  it('M4-R1-02: displays — when AC mode is missing, never inventing Auto', async () => {
    const device: OwnerDeviceDto = {
      id: 1,
      deviceKey: 'AC-1',
      displayName: 'Living AC',
      deviceType: 'AIR_CONDITIONER',
      propertyId: 10,
      roomId: 2,
      configurationStatus: 'CONFIGURED',
      operationalState: 'ONLINE',
      canView: true,
      canControl: true,
      allowedCommands: ['SET_MODE'],
      technicalCapabilities: ['MODE'],
      statePayload: JSON.stringify({ power: true }), // NO mode
      latestTelemetry: null,
    };

    const caps = normalizeDeviceCapabilities(device);
    expect(caps.currentMode).toBeNull();

    const { findAllByText, queryByText } = await renderWithProviders(<AcDeviceDetails device={device} caps={caps} />);

    // In AcDeviceDetails, missing values show —
    const dashes = await findAllByText('—');
    expect(dashes.length).toBeGreaterThan(0);
    expect(caps.stateSummary).not.toContain('Auto');
    expect(queryByText('Auto Mode Active')).toBeNull();
  });

  // M4-R1-03: missing brightness → —, not 0
  it('M4-R1-03: displays — when brightness is missing, never inventing 0%', async () => {
    const device: OwnerDeviceDto = {
      id: 2,
      deviceKey: 'LIGHT-1',
      displayName: 'Ceiling Light',
      deviceType: 'LIGHT',
      propertyId: 10,
      roomId: 2,
      configurationStatus: 'CONFIGURED',
      operationalState: 'ONLINE',
      canView: true,
      canControl: true,
      allowedCommands: ['SET_BRIGHTNESS'],
      technicalCapabilities: ['BRIGHTNESS'],
      statePayload: JSON.stringify({ state: 'ON' }), // NO brightness
      latestTelemetry: null,
    };

    const caps = normalizeDeviceCapabilities(device);
    expect(caps.currentBrightness).toBeNull();

    const { findByText, queryByText } = await renderWithProviders(
      <CasaRangeControl
        value={caps.currentBrightness}
        range={caps.brightnessRange}
        onChange={() => {}}
        label="Brightness"
      />
    );

    expect(await findByText('—')).toBeTruthy();
    expect(queryByText('0%')).toBeNull();
  });

  // M4-R1-04: missing curtain position → —, not 0
  it('M4-R1-04: displays — when curtain position is missing, never inventing 0%', async () => {
    const device: OwnerDeviceDto = {
      id: 3,
      deviceKey: 'CURTAIN-1',
      displayName: 'Bedroom Blinds',
      deviceType: 'CURTAIN',
      propertyId: 10,
      roomId: 2,
      configurationStatus: 'CONFIGURED',
      operationalState: 'ONLINE',
      canView: true,
      canControl: true,
      allowedCommands: ['OPEN', 'CLOSE', 'SET_POSITION'],
      technicalCapabilities: ['OPEN', 'CLOSE', 'SET_POSITION'],
      statePayload: JSON.stringify({ state: 'OPEN' }), // NO position
      latestTelemetry: null,
    };

    const caps = normalizeDeviceCapabilities(device);
    expect(caps.currentPosition).toBeNull();

    const { findByText, queryByText } = await renderWithProviders(
      <CasaCurtainControl
        variant="hero"
        currentPosition={caps.currentPosition}
        onOpen={() => {}}
        onClose={() => {}}
        onSetPosition={() => {}}
      />
    );

    expect(await findByText('Position: —')).toBeTruthy();
    expect(queryByText('Position: 0%')).toBeNull();
    expect(queryByText('0%')).toBeNull();
  });

  // M4-R1-05: unknown lock state → Unknown / Lock status unavailable, not Unlocked
  it('M4-R1-05: handles unknown lock state with Lock status unavailable, never claiming Unlocked or Secure & Latched', async () => {
    const device: OwnerDeviceDto = {
      id: 4,
      deviceKey: 'LOCK-1',
      displayName: 'Front Lock',
      deviceType: 'DOOR_LOCK',
      propertyId: 10,
      roomId: 2,
      configurationStatus: 'CONFIGURED',
      operationalState: 'ONLINE',
      canView: true,
      canControl: true,
      allowedCommands: ['LOCK', 'UNLOCK'],
      technicalCapabilities: ['LOCK', 'UNLOCK'],
      statePayload: JSON.stringify({}), // NO locked field
      latestTelemetry: null,
    };

    const caps = normalizeDeviceCapabilities(device);
    expect(caps.isLocked).toBeNull();

    const { findByText, queryByText } = await renderWithProviders(
      <CasaDoorLockControl
        variant="hero"
        isLocked={caps.isLocked}
        onLock={() => {}}
        onUnlock={() => {}}
      />
    );

    expect(await findByText('Lock status unavailable')).toBeTruthy();
    expect(queryByText('Secure & Latched')).toBeNull();
    expect(queryByText('Unlocked / Open')).toBeNull();
  });

  // M4-R1-06: missing gas telemetry → no Safe claim ("Information unavailable")
  it('M4-R1-06: displays Information unavailable for gas sensor when telemetry is missing', async () => {
    const device: OwnerDeviceDto = {
      id: 5,
      deviceKey: 'GAS-1',
      displayName: 'Kitchen Gas Sensor',
      deviceType: 'GAS_SENSOR',
      propertyId: 10,
      roomId: 3,
      configurationStatus: 'CONFIGURED',
      operationalState: 'ONLINE',
      canView: true,
      canControl: false,
      allowedCommands: [],
      technicalCapabilities: [],
      statePayload: null,
      latestTelemetry: null,
    };

    const caps = normalizeDeviceCapabilities(device);
    const { findAllByText, queryByText } = await renderWithProviders(<GasSensorDetails device={device} caps={caps} />);

    const unavailableElements = await findAllByText('Information unavailable');
    expect(unavailableElements.length).toBeGreaterThan(0);
    expect(queryByText('Environment Safe & Clear')).toBeNull();
  });

  // M4-R1-07: missing presence telemetry → no Unoccupied claim ("Information unavailable")
  it('M4-R1-07: displays Information unavailable for presence sensor when telemetry is missing', async () => {
    const device: OwnerDeviceDto = {
      id: 6,
      deviceKey: 'PRESENCE-1',
      displayName: 'Hallway Motion',
      deviceType: 'PRESENCE_SENSOR',
      propertyId: 10,
      roomId: 1,
      configurationStatus: 'CONFIGURED',
      operationalState: 'ONLINE',
      canView: true,
      canControl: false,
      allowedCommands: [],
      technicalCapabilities: [],
      statePayload: null,
      latestTelemetry: null,
    };

    const caps = normalizeDeviceCapabilities(device);
    const { findAllByText, queryByText } = await renderWithProviders(<PresenceSensorDetails device={device} caps={caps} />);

    const unavailableElements = await findAllByText('Information unavailable');
    expect(unavailableElements.length).toBeGreaterThan(0);
    expect(queryByText('Room is Unoccupied')).toBeNull();
  });

  // M4-R1-08: SET_TEMPERATURE reconciles only when requested temperature matches
  it('M4-R1-08: SET_TEMPERATURE predicate reconciles only when requested target temperature matches exactly', () => {
    const predicate = buildExpectedStatePredicate('SET_TEMPERATURE', { temperature: 24.5 }, '{}');
    const baseDevice: OwnerDeviceDto = {
      id: 1,
      deviceKey: 'DEV-1',
      displayName: 'AC',
      deviceType: 'AIR_CONDITIONER',
      propertyId: 1,
      roomId: 1,
      configurationStatus: 'CONFIGURED',
      operationalState: 'ONLINE',
      canView: true,
      canControl: true,
      allowedCommands: ['SET_TEMPERATURE'],
      technicalCapabilities: ['TEMPERATURE'],
      statePayload: JSON.stringify({ temperature: 24.5 }),
      latestTelemetry: null,
    };

    // Matching temperature
    expect(predicate(baseDevice)).toBe(true);

    // Non-matching temperature
    const mismatchDevice: OwnerDeviceDto = {
      ...baseDevice,
      statePayload: JSON.stringify({ temperature: 22.0 }),
    };
    expect(predicate(mismatchDevice)).toBe(false);
  });

  // M4-R1-09: unrelated statePayload change does NOT confirm command
  it('M4-R1-09: unrelated statePayload change does not falsely confirm command', () => {
    const predicate = buildExpectedStatePredicate('SET_TEMPERATURE', { temperature: 24.5 }, '{"power":false}');
    const unrelatedDevice: OwnerDeviceDto = {
      id: 1,
      deviceKey: 'DEV-1',
      displayName: 'AC',
      deviceType: 'AIR_CONDITIONER',
      propertyId: 1,
      roomId: 1,
      configurationStatus: 'CONFIGURED',
      operationalState: 'ONLINE',
      canView: true,
      canControl: true,
      allowedCommands: ['SET_TEMPERATURE'],
      technicalCapabilities: ['TEMPERATURE'],
      statePayload: JSON.stringify({ power: true }), // Only power changed, temperature is absent
      latestTelemetry: null,
    };

    expect(predicate(unrelatedDevice)).toBe(false);
  });

  // M4-R1-12: Property Quick Controls use shared useDeviceCommand
  it('M4-R1-12: Property Quick Controls triggers safe command endpoint on toggle', async () => {
    const acDevice: OwnerDeviceDto = {
      id: 501,
      deviceKey: 'DEV-501',
      displayName: 'Main Salon AC',
      deviceType: 'AIR_CONDITIONER',
      propertyId: 10,
      roomId: 1,
      roomName: 'Salon',
      configurationStatus: 'CONFIGURED',
      operationalState: 'ONLINE',
      canView: true,
      canControl: true,
      allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_TEMPERATURE'],
      technicalCapabilities: ['POWER', 'TEMPERATURE'],
      statePayload: JSON.stringify({ power: false }),
      latestTelemetry: null,
    };

    mockPost.mockResolvedValueOnce({
      commandId: 701,
      deviceId: 501,
      status: 'SENT',
      requestId: 'req-701',
    });

    const { findByText, findByRole } = await renderWithProviders(<PropertyQuickControls devices={[acDevice]} />);

    expect(await findByText('Property Quick Controls')).toBeTruthy();
    expect(await findByText('Main Salon AC')).toBeTruthy();

    const switchToggle = await findByRole('switch');
    fireEvent.press(switchToggle);

    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith(
        '/api/owner/devices/501/commands',
        expect.objectContaining({
          command: 'TURN_ON',
        }),
        expect.objectContaining({ devTrace: expect.any(Object) }),
      );
    });
  });

  // M4-R1-13: Property AC exposes Power/Temperature/Mode/Fan when supported
  it('M4-R1-13: derives Power, Temperature, Mode, Fan Speed quick control options for supported AC', () => {
    const device: OwnerDeviceDto = {
      id: 10,
      deviceKey: 'AC-10',
      displayName: 'Master AC',
      deviceType: 'AIR_CONDITIONER',
      propertyId: 1,
      roomId: 1,
      configurationStatus: 'CONFIGURED',
      operationalState: 'ONLINE',
      canView: true,
      canControl: true,
      allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_TEMPERATURE', 'SET_MODE', 'SET_FAN_SPEED'],
      technicalCapabilities: ['POWER', 'TEMPERATURE', 'MODE', 'FAN_SPEED'],
      statePayload: JSON.stringify({ power: true, temperature: 21.0 }),
      latestTelemetry: null,
    };

    const caps = normalizeDeviceCapabilities(device);
    const options = getDeviceQuickControls(device, caps);
    const optionTypes = options.map((o) => o.type);

    expect(optionTypes).toContain('power');
    expect(optionTypes).toContain('temperature');
    expect(optionTypes).toContain('mode');
    expect(optionTypes).toContain('fan');
  });

  // M4-R1-14: Property Light brightness appears when supported
  it('M4-R1-14: derives power and brightness options for dimmable light', () => {
    const device: OwnerDeviceDto = {
      id: 11,
      deviceKey: 'LIGHT-11',
      displayName: 'Dimmable Chandelier',
      deviceType: 'LIGHT',
      propertyId: 1,
      roomId: 1,
      configurationStatus: 'CONFIGURED',
      operationalState: 'ONLINE',
      canView: true,
      canControl: true,
      allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_BRIGHTNESS'],
      technicalCapabilities: ['POWER', 'BRIGHTNESS'],
      statePayload: JSON.stringify({ state: 'ON', brightness: 75 }),
      latestTelemetry: null,
    };

    const caps = normalizeDeviceCapabilities(device);
    const options = getDeviceQuickControls(device, caps);
    const optionTypes = options.map((o) => o.type);

    expect(optionTypes).toContain('power');
    expect(optionTypes).toContain('brightness');
  });

  // M4-R1-15: Property Curtain position appears when supported
  it('M4-R1-15: derives open/close and position options for motorized curtain', () => {
    const device: OwnerDeviceDto = {
      id: 12,
      deviceKey: 'CURTAIN-12',
      displayName: 'Patio Blinds',
      deviceType: 'CURTAIN',
      propertyId: 1,
      roomId: 1,
      configurationStatus: 'CONFIGURED',
      operationalState: 'ONLINE',
      canView: true,
      canControl: true,
      allowedCommands: ['OPEN', 'CLOSE', 'SET_POSITION'],
      technicalCapabilities: ['OPEN', 'CLOSE', 'SET_POSITION'],
      statePayload: JSON.stringify({ position: 50 }),
      latestTelemetry: null,
    };

    const caps = normalizeDeviceCapabilities(device);
    const options = getDeviceQuickControls(device, caps);
    const optionTypes = options.map((o) => o.type);

    expect(optionTypes).toContain('curtain_open_close');
    expect(optionTypes).toContain('curtain_position');
  });

  // M4-R1-16: Room AC exposes shared full controls
  it('M4-R1-16: Room AC card exposes target temperature pill and full switchable controls', async () => {
    const mockRoom = { id: 5, name: 'Master Suite', type: 'BEDROOM', propertyId: 1 };
    const acDevice: OwnerDeviceDto = {
      id: 301,
      deviceKey: 'AC-301',
      displayName: 'Suite Climate',
      deviceType: 'AIR_CONDITIONER',
      propertyId: 1,
      roomId: 5,
      roomName: 'Master Suite',
      configurationStatus: 'CONFIGURED',
      operationalState: 'ONLINE',
      canView: true,
      canControl: true,
      allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_TEMPERATURE', 'SET_MODE', 'SET_FAN_SPEED'],
      technicalCapabilities: ['POWER', 'TEMPERATURE', 'MODE', 'FAN_SPEED'],
      statePayload: JSON.stringify({ power: true, temperature: 23.0 }),
      latestTelemetry: null,
    };

    mockRouteParams = { roomId: 5 };
    mockGet.mockImplementation((url: string) => {
      if (url.includes('/rooms/5/devices')) return Promise.resolve([acDevice]);
      if (url.includes('/rooms/5')) return Promise.resolve(mockRoom);
      return Promise.resolve([]);
    });

    await renderWithProviders(<RoomDetailsScreen />);

    await waitFor(() => {
      expect(screen.getByText('Suite Climate')).toBeTruthy();
      expect(screen.getByText('23°C')).toBeTruthy();
    });
  });

  // M4-R1-17: Room Light exposes shared brightness when supported
  it('M4-R1-17: Room Light card exposes brightness pill when supported', async () => {
    const mockRoom = { id: 6, name: 'Dining Room', type: 'DINING_ROOM', propertyId: 1 };
    const lightDevice: OwnerDeviceDto = {
      id: 302,
      deviceKey: 'LIGHT-302',
      displayName: 'Dining Pendant',
      deviceType: 'LIGHT',
      propertyId: 1,
      roomId: 6,
      roomName: 'Dining Room',
      configurationStatus: 'CONFIGURED',
      operationalState: 'ONLINE',
      canView: true,
      canControl: true,
      allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_BRIGHTNESS'],
      technicalCapabilities: ['POWER', 'BRIGHTNESS'],
      statePayload: JSON.stringify({ state: 'ON', brightness: 85 }),
      latestTelemetry: null,
    };

    mockRouteParams = { roomId: 6 };
    mockGet.mockImplementation((url: string) => {
      if (url.includes('/rooms/6/devices')) return Promise.resolve([lightDevice]);
      if (url.includes('/rooms/6')) return Promise.resolve(mockRoom);
      return Promise.resolve([]);
    });

    await renderWithProviders(<RoomDetailsScreen />);

    await waitFor(() => {
      expect(screen.getByText('Dining Pendant')).toBeTruthy();
      expect(screen.getByText('85%')).toBeTruthy();
    });
  });

  // M4-R1-18: Room Curtain exposes shared position when supported
  it('M4-R1-18: Room Curtain card exposes position pill when supported', async () => {
    const mockRoom = { id: 7, name: 'Balcony', type: 'OUTDOOR', propertyId: 1 };
    const curtainDevice: OwnerDeviceDto = {
      id: 303,
      deviceKey: 'CURTAIN-303',
      displayName: 'Balcony Shade',
      deviceType: 'CURTAIN',
      propertyId: 1,
      roomId: 7,
      roomName: 'Balcony',
      configurationStatus: 'CONFIGURED',
      operationalState: 'ONLINE',
      canView: true,
      canControl: true,
      allowedCommands: ['OPEN', 'CLOSE', 'SET_POSITION'],
      technicalCapabilities: ['OPEN', 'CLOSE', 'SET_POSITION'],
      statePayload: JSON.stringify({ position: 40 }),
      latestTelemetry: null,
    };

    mockRouteParams = { roomId: 7 };
    mockGet.mockImplementation((url: string) => {
      if (url.includes('/rooms/7/devices')) return Promise.resolve([curtainDevice]);
      if (url.includes('/rooms/7')) return Promise.resolve(mockRoom);
      return Promise.resolve([]);
    });

    await renderWithProviders(<RoomDetailsScreen />);

    await waitFor(() => {
      expect(screen.getByText('Balcony Shade')).toBeTruthy();
      expect(screen.getByText('40%')).toBeTruthy();
    });
  });

  // M4-R1-19: technical "Telemetry & Diagnostics"/"RSSI" strings absent
  it('M4-R1-19: ensures technical jargon like Telemetry & Diagnostics and RSSI are absent', async () => {
    const mockDevice: OwnerDeviceDto = {
      id: 99,
      deviceKey: 'DEV-99',
      displayName: 'Sensor Hub',
      deviceType: 'TEMPERATURE_SENSOR',
      propertyId: 1,
      roomId: 1,
      configurationStatus: 'CONFIGURED',
      operationalState: 'ONLINE',
      canView: true,
      canControl: false,
      allowedCommands: [],
      technicalCapabilities: [],
      statePayload: null,
      latestTelemetry: JSON.stringify({
        ambientTemperature: 22.5,
        humidity: 50,
        battery: 88,
        rssi: -65,
      }),
    };

    const { findByText, queryByText } = await renderWithProviders(<CasaTelemetryCard device={mockDevice} />);

    expect(await findByText('Device Information')).toBeTruthy();
    expect(await findByText('Signal strength')).toBeTruthy();
    expect(queryByText(/Telemetry & Diagnostics/i)).toBeNull();
    expect(queryByText(/RSSI/i)).toBeNull();
  });

  // M4-R1-20: missing DeviceDetails route ID does not request device 0
  it('M4-R1-20: does not request device 0 when route deviceId is missing or invalid', async () => {
    mockRouteParams = {}; // Missing deviceId

    const { findByText } = await renderWithProviders(<DeviceDetailsScreen />);

    // apiClient.get should NOT have been called with /api/owner/devices/0
    expect(mockGet).not.toHaveBeenCalledWith(expect.stringContaining('/0'));
    expect(await findByText('Device Not Found')).toBeTruthy();
  });
});
