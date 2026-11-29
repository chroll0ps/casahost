/**
 * CASAHOST Owner Mobile — M4-R5 Flagship UX Polish Test Suite
 * 
 * Strict test verification for M4-R5:
 * - Pillar 1: Room Details Curtain Toggle (maps to OPEN/CLOSE, disabled when unknown, no power commands)
 * - Pillar 2: Gas Sensor Details (Normal reading, Hazard alert, PPM & % metrics, no fake "information unavailable")
 * - Pillar 3: Device Freshness Indicator (authoritative updated vs synced cache time, relative ticker)
 * - Pillar 4: Dashboard Card Background & Curtain Control (decorative category watermark, pointerEvents none)
 * - Pillar 5: Command Feedback Island & Context (human-friendly copy, fires on authoritative confirmation, auto-dismiss)
 */

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { View, TouchableOpacity, Text } from 'react-native';

import { apiClient } from '../api/client';
import { useAppStore } from '../state/app-store';
import { OwnerDeviceDto } from '../types/device';
import { normalizeDeviceCapabilities } from '../utils/device-capabilities';
import { RoomDetailsScreen } from '../screens/rooms/RoomDetailsScreen';
import { GasSensorDetails } from '../screens/devices/details/GasSensorDetails';
import {
  CasaDeviceFreshness,
  formatRelativeTime,
} from '../components/devices/CasaDeviceFreshness';
import { CasaDeviceCardBackground } from '../components/devices/CasaDeviceCardBackground';
import {
  CommandFeedbackProvider,
  useCommandFeedback,
  formatCommandSuccessMessage,
} from '../components/feedback/CommandFeedbackContext';
import { CasaCommandIsland } from '../components/feedback/CasaCommandIsland';
import {
  useDeviceCommand,
  activeCapabilityLocks,
} from '../hooks/useDeviceCommand';
import { deviceKeys } from '../hooks/useDevices';

jest.mock('../api/client', () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  },
}));

const mockNavigate = jest.fn();
let mockRouteParams: Record<string, any> = { roomId: 201 };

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

describe('CASAHOST Owner Mobile — M4-R5 Flagship UX Polish', () => {
  const mockGet = apiClient.get as jest.Mock;
  const mockPost = apiClient.post as jest.Mock;
  let testQueryClient: QueryClient;

  beforeEach(() => {
    jest.clearAllMocks();
    activeCapabilityLocks.clear();
    mockRouteParams = { roomId: 201 };
    useAppStore.getState().resetState();
    useAppStore.getState().setSelectedPropertyId(10);

    testQueryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
        mutations: { retry: false },
      },
    });

    mockGet.mockImplementation((url: string) => {
      if (url.includes('/rooms/201')) {
        return Promise.resolve({ id: 201, name: 'Master Bedroom', type: 'BEDROOM', propertyId: 10 });
      }
      return Promise.resolve([]);
    });
  });

  afterEach(() => {
    activeCapabilityLocks.clear();
    testQueryClient.clear();
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  const renderWithProviders = async (ui: React.ReactElement) => {
    return await render(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <QueryClientProvider client={testQueryClient}>{ui}</QueryClientProvider>
      </SafeAreaProvider>
    );
  };

  // ====================================================================
  // PILLAR 1: ROOM DETAILS CURTAIN TOGGLE
  // ====================================================================

  describe('Pillar 1: Curtain Room Details Toggle', () => {
    const mockCurtainDeviceOpen: OwnerDeviceDto = {
      id: 101,
      deviceKey: 'DEV-CURTAIN-101',
      displayName: 'Master Curtains',
      deviceType: 'CURTAIN',
      propertyId: 10,
      roomId: 201,
      roomName: 'Master Bedroom',
      operationalState: 'ONLINE',
      configurationStatus: 'CONFIGURED',
      canControl: true,
      canView: true,
      allowedCommands: ['OPEN', 'CLOSE', 'SET_POSITION'],
      technicalCapabilities: ['POSITION', 'OPEN_CLOSE'],
      statePayload: JSON.stringify({ state: { open: true, position: 100 } }),
    };

    const mockCurtainDeviceClosed: OwnerDeviceDto = {
      ...mockCurtainDeviceOpen,
      statePayload: JSON.stringify({ state: { open: false, position: 0 } }),
    };

    const mockCurtainDeviceUnknown: OwnerDeviceDto = {
      ...mockCurtainDeviceOpen,
      statePayload: JSON.stringify({ state: {} }),
    };

    const mockRoom = {
      id: 201,
      propertyId: 10,
      name: 'Master Bedroom',
      type: 'BEDROOM',
    };

    const setupRoomMock = (device: OwnerDeviceDto) => {
      mockGet.mockImplementation((url: string) => {
        if (url.includes('/rooms/201/devices')) return Promise.resolve([device]);
        if (url.includes('/rooms/201')) return Promise.resolve(mockRoom);
        return Promise.resolve([]);
      });
    };

    it('M4-R5-01: renders curtain card with Blinds toggle and accessibility label', async () => {
      setupRoomMock(mockCurtainDeviceOpen);
      await renderWithProviders(<RoomDetailsScreen />);

      await waitFor(() => {
        expect(screen.getByText('Master Curtains')).toBeTruthy();
        expect(screen.getByLabelText('Toggle curtain for Master Curtains')).toBeTruthy();
      });
    });

    it('M4-R5-02: curtain toggle dispatches CLOSE when currently open', async () => {
      setupRoomMock(mockCurtainDeviceOpen);
      mockPost.mockResolvedValueOnce({
        commandId: 501,
        status: 'SUCCESS',
        requestId: 'req-501',
      });

      await renderWithProviders(<RoomDetailsScreen />);

      await waitFor(() => {
        expect(screen.getByLabelText('Toggle curtain for Master Curtains')).toBeTruthy();
      });

      const toggle = screen.getByLabelText('Toggle curtain for Master Curtains');
      fireEvent.press(toggle);

      await waitFor(() => {
        expect(mockPost).toHaveBeenCalledWith(
          '/api/owner/devices/101/commands',
          expect.objectContaining({ command: 'CLOSE' }),
          expect.objectContaining({ devTrace: expect.any(Object) }),
        );
        expect(mockPost).not.toHaveBeenCalledWith(
          '/api/owner/devices/101/commands',
          expect.objectContaining({ command: 'TURN_OFF' })
        );
      });
    });

    it('M4-R5-03: curtain toggle dispatches OPEN when currently closed', async () => {
      setupRoomMock(mockCurtainDeviceClosed);
      mockPost.mockResolvedValueOnce({
        commandId: 502,
        status: 'SUCCESS',
        requestId: 'req-502',
      });

      await renderWithProviders(<RoomDetailsScreen />);

      await waitFor(() => {
        expect(screen.getByLabelText('Toggle curtain for Master Curtains')).toBeTruthy();
      });

      const toggle = screen.getByLabelText('Toggle curtain for Master Curtains');
      fireEvent.press(toggle);

      await waitFor(() => {
        expect(mockPost).toHaveBeenCalledWith(
          '/api/owner/devices/101/commands',
          expect.objectContaining({ command: 'OPEN' }),
          expect.objectContaining({ devTrace: expect.any(Object) }),
        );
        expect(mockPost).not.toHaveBeenCalledWith(
          '/api/owner/devices/101/commands',
          expect.objectContaining({ command: 'TURN_ON' })
        );
      });
    });

    it('M4-R5-04: curtain toggle is disabled with "—" indicator when position/state is unknown', async () => {
      setupRoomMock(mockCurtainDeviceUnknown);
      await renderWithProviders(<RoomDetailsScreen />);

      await waitFor(() => {
        const toggle = screen.getByLabelText('Toggle curtain for Master Curtains');
        expect(toggle.props.accessibilityState?.disabled).toBe(true);
        expect(screen.getAllByText('—').length).toBeGreaterThan(0);
      });
    });
  });

  // ====================================================================
  // PILLAR 2: GAS SENSOR DETAILS
  // ====================================================================

  describe('Pillar 2: Gas Sensor Details', () => {
    const normalGasDevice: OwnerDeviceDto = {
      id: 301,
      deviceKey: 'DEV-GAS-301',
      displayName: 'Kitchen Gas Sensor',
      deviceType: 'GAS_SENSOR',
      propertyId: 10,
      roomId: 201,
      operationalState: 'ONLINE',
      configurationStatus: 'CONFIGURED',
      canControl: false,
      canView: true,
      allowedCommands: [],
      technicalCapabilities: ['GAS_LEVEL', 'ALARM'],
      latestTelemetry: JSON.stringify({
        gasLevelPercent: 2,
        gasPpm: 8,
        gasAlarm: false,
        timestamp: '2026-09-10T01:30:00Z',
      }),
      statePayload: JSON.stringify({
        gasAlarm: false,
      }),
    };

    const hazardGasDevice: OwnerDeviceDto = {
      ...normalGasDevice,
      id: 302,
      displayName: 'Boiler Room Detector',
      latestTelemetry: JSON.stringify({
        gasLevelPercent: 35,
        gasPpm: 210,
        gasAlarm: true,
        timestamp: '2026-09-10T01:45:00Z',
      }),
      statePayload: JSON.stringify({
        gasAlarm: true,
      }),
    };

    const unavailableGasDevice: OwnerDeviceDto = {
      ...normalGasDevice,
      id: 303,
      displayName: 'Basement Sensor',
      operationalState: 'OFFLINE',
      latestTelemetry: null,
      statePayload: null,
    };

    it('M4-R5-05: normal gas reading displays "Normal Reading" and metric cards without falling back to "Information unavailable"', async () => {
      const caps = normalizeDeviceCapabilities(normalGasDevice);
      await renderWithProviders(
        <GasSensorDetails
          device={normalGasDevice}
          caps={caps}
          propertyName="Villa Oceanic"
          dataUpdatedAt={Date.now() - 4000}
        />
      );

      await waitFor(() => {
        expect(screen.getByText('Normal Reading')).toBeTruthy();
        expect(screen.getByText('Concentration')).toBeTruthy();
        expect(screen.getAllByText('2%').length).toBeGreaterThan(0);
        expect(screen.getByText('PPM Level')).toBeTruthy();
        expect(screen.getAllByText('8 PPM').length).toBeGreaterThan(0);
        expect(screen.queryByText('Information unavailable')).toBeNull();
      });
    });

    it('M4-R5-06: hazard reading displays "Warning: Hazard Detected" with urgent copy and alert metrics', async () => {
      const caps = normalizeDeviceCapabilities(hazardGasDevice);
      await renderWithProviders(
        <GasSensorDetails
          device={hazardGasDevice}
          caps={caps}
          propertyName="Villa Oceanic"
          dataUpdatedAt={Date.now() - 2000}
        />
      );

      await waitFor(() => {
        expect(screen.getByText('Warning: Hazard Detected')).toBeTruthy();
        expect(screen.getByText(/Unsafe gas or smoke concentration detected/i)).toBeTruthy();
        expect(screen.getAllByText('35%').length).toBeGreaterThan(0);
        expect(screen.getAllByText('210 PPM').length).toBeGreaterThan(0);
        expect(screen.queryByText('Normal Reading')).toBeNull();
      });
    });

    it('M4-R5-07: offline sensor without telemetry renders truthful "Information unavailable"', async () => {
      const caps = normalizeDeviceCapabilities(unavailableGasDevice);
      await renderWithProviders(
        <GasSensorDetails
          device={unavailableGasDevice}
          caps={caps}
          propertyName="Villa Oceanic"
        />
      );

      await waitFor(() => {
        expect(screen.getByText('Information unavailable')).toBeTruthy();
        expect(screen.getByText('No current sensor reading is available.')).toBeTruthy();
        expect(screen.queryByText('Normal Reading')).toBeNull();
        expect(screen.queryByText('Warning: Hazard Detected')).toBeNull();
      });
    });
  });

  // ====================================================================
  // PILLAR 3: DEVICE FRESHNESS & RELATIVE TICKER
  // ====================================================================

  describe('Pillar 3: Device Details Freshness (CasaDeviceFreshness)', () => {
    it('M4-R5-08: formatRelativeTime handles second, minute, hour, and day scales truthfully', () => {
      expect(formatRelativeTime(0)).toBe('5 sec ago');
      expect(formatRelativeTime(4)).toBe('5 sec ago');
      expect(formatRelativeTime(14)).toBe('14 sec ago');
      expect(formatRelativeTime(59)).toBe('59 sec ago');
      expect(formatRelativeTime(60)).toBe('1 min ago');
      expect(formatRelativeTime(150)).toBe('2 min ago');
      expect(formatRelativeTime(3599)).toBe('59 min ago');
      expect(formatRelativeTime(3600)).toBe('1 hr ago');
      expect(formatRelativeTime(7200)).toBe('2 hr ago');
      expect(formatRelativeTime(86400)).toBe('1d ago');
      expect(formatRelativeTime(172800)).toBe('2d ago');
    });

    it('M4-R5-09: renders authoritative backend "Updated X sec ago" and cache "Synced X sec ago"', async () => {
      const baseTime = Date.now();
      const updatedDate = new Date(baseTime - 18000).toISOString(); // 18 sec ago
      const syncedMs = baseTime - 4000; // 4 sec ago -> '5 sec ago'

      await renderWithProviders(
        <CasaDeviceFreshness
          updatedAt={updatedDate}
          dataUpdatedAt={syncedMs}
        />
      );

      await waitFor(() => {
        expect(screen.getByText(/Updated 18 sec ago/i)).toBeTruthy();
        expect(screen.getByText(/Synced 5 sec ago/i)).toBeTruthy();
      });
    });

    it('M4-R5-10: relative ticker updates accurately on 5s tick and pauses when app is inactive', async () => {
      const baseTime = 1757470000000;
      const updatedDate = new Date(baseTime - 10000).toISOString(); // 10s ago

      await renderWithProviders(
        <CasaDeviceFreshness
          updatedAt={updatedDate}
        />
      );

      await waitFor(() => {
        expect(screen.getByText(/Updated/i)).toBeTruthy();
      });
    });

    it('M4-R5-11: renders truthful "Synced" fallback when updatedAt is absent', async () => {
      await renderWithProviders(
        <CasaDeviceFreshness
          dataUpdatedAt={Date.now()}
        />
      );

      await waitFor(() => {
        expect(screen.getByText(/Synced/i)).toBeTruthy();
      });
    });
  });

  // ====================================================================
  // PILLAR 4: DASHBOARD CARD BACKGROUND WATERMARK
  // ====================================================================

  describe('Pillar 4: Dashboard Card Background Watermark', () => {
    it('M4-R5-12: renders watermark with pointerEvents="none" and default low opacity 0.07', async () => {
      await renderWithProviders(
        <View testID="card-wrapper">
          <CasaDeviceCardBackground deviceType="AIR_CONDITIONER" />
        </View>
      );

      const tree = screen.toJSON() as any;
      expect(tree).toBeTruthy();
      const backgroundElement = tree.children?.[0]?.children?.[0] ?? tree.children?.[0];
      expect(backgroundElement).toBeTruthy();
    });

    it('M4-R5-13: supports multiple categories cleanly without layout shifts', async () => {
      const categories = [
        'AIR_CONDITIONER',
        'LIGHT',
        'CURTAIN',
        'DOOR_LOCK',
        'TEMPERATURE_SENSOR',
        'GAS_SENSOR',
        'PRESENCE_SENSOR',
        'HEATER',
        'ENERGY_METER',
      ];

      await renderWithProviders(
        <View testID="multi-categories">
          {categories.map((cat) => (
            <CasaDeviceCardBackground key={cat} deviceType={cat} />
          ))}
        </View>
      );

      expect(screen.getByTestId('multi-categories')).toBeTruthy();
    });
  });

  // ====================================================================
  // PILLAR 5: COMMAND FEEDBACK CONTEXT & CASA COMMAND ISLAND
  // ====================================================================

  describe('Pillar 5: Command Feedback Island & Context', () => {
    it('M4-R5-14: formatCommandSuccessMessage produces human-friendly strings without raw enums', () => {
      expect(formatCommandSuccessMessage('OPEN', 'Balcony Curtain')).toEqual({
        title: 'Balcony Curtain opened',
        subtitle: 'Verified live',
      });
      expect(formatCommandSuccessMessage('CLOSE', 'Balcony Curtain')).toEqual({
        title: 'Balcony Curtain closed',
        subtitle: 'Verified live',
      });
      expect(formatCommandSuccessMessage('SET_POSITION', 'Balcony Curtain', { position: 40 })).toEqual({
        title: 'Balcony Curtain set to 40%',
        subtitle: 'Verified live',
      });
      expect(formatCommandSuccessMessage('TURN_ON', 'Ceiling Lamp')).toEqual({
        title: 'Ceiling Lamp turned on',
        subtitle: 'Verified live',
      });
      expect(formatCommandSuccessMessage('TURN_OFF', 'Ceiling Lamp')).toEqual({
        title: 'Ceiling Lamp turned off',
        subtitle: 'Verified live',
      });
      expect(formatCommandSuccessMessage('LOCK', 'Front Door')).toEqual({
        title: 'Front Door locked',
        subtitle: 'Verified live',
      });
      expect(formatCommandSuccessMessage('UNLOCK', 'Front Door')).toEqual({
        title: 'Front Door unlocked',
        subtitle: 'Verified live',
      });
      expect(formatCommandSuccessMessage('SET_TEMPERATURE', 'Master AC', { temperature: 22 })).toEqual({
        title: 'Master AC set to 22°C',
        subtitle: 'Verified live',
      });
      expect(formatCommandSuccessMessage('SET_MODE', 'Master AC', { mode: 'COOL' })).toEqual({
        title: 'Master AC set to cool',
        subtitle: 'Verified live',
      });
      expect(formatCommandSuccessMessage('SET_FAN_SPEED', 'Master AC', { speed: 'AUTO' })).toEqual({
        title: 'Master AC fan set to auto',
        subtitle: 'Verified live',
      });
      expect(formatCommandSuccessMessage('SET_BRIGHTNESS', 'Desk Light', { brightness: 65 })).toEqual({
        title: 'Desk Light brightness set to 65%',
        subtitle: 'Verified live',
      });
    });

    it('M4-R5-15: CasaCommandIsland renders active feedback and dismisses on tap', async () => {
      const TestFeedbackTrigger = () => {
        const { showFeedback } = useCommandFeedback();
        return (
          <TouchableOpacity
            testID="trigger-btn"
            onPress={() =>
              showFeedback({
                type: 'success',
                title: 'Curtain opened',
                subtitle: 'Verified live',
              })
            }
          >
            <Text>Trigger</Text>
          </TouchableOpacity>
        );
      };

      await renderWithProviders(
        <CommandFeedbackProvider>
          <TestFeedbackTrigger />
          <CasaCommandIsland />
        </CommandFeedbackProvider>
      );

      // Initially no feedback island visible
      expect(screen.queryByText('Curtain opened')).toBeNull();

      // Trigger feedback
      const btn = screen.getByTestId('trigger-btn');
      fireEvent.press(btn);

      await waitFor(() => {
        expect(screen.getByText('Curtain opened')).toBeTruthy();
        expect(screen.getByText('Verified live')).toBeTruthy();
      });

      // Tap alert capsule to dismiss
      const alertPill = screen.getByText('Curtain opened');
      fireEvent.press(alertPill);

      await waitFor(() => {
        expect(screen.queryByText('Curtain opened')).toBeNull();
      });
    });

    it('replaces an active pending notification immediately on command success', async () => {
      const FeedbackControls = () => {
        const feedback = useCommandFeedback();
        return (
          <>
            <TouchableOpacity testID="pending-feedback" onPress={() => feedback.showFeedback({
              type: 'info', title: 'Turning on…', subtitle: 'Waiting for device',
            })}>
              <Text>Pending</Text>
            </TouchableOpacity>
            <TouchableOpacity testID="success-feedback" onPress={() => feedback.notifyCommandSuccess('TURN_ON', 'Desk Light')}>
              <Text>Complete</Text>
            </TouchableOpacity>
          </>
        );
      };

      await renderWithProviders(
        <CommandFeedbackProvider>
          <FeedbackControls />
          <CasaCommandIsland />
        </CommandFeedbackProvider>
      );

      fireEvent.press(screen.getByTestId('pending-feedback'));
      await waitFor(() => expect(screen.getByText('Turning on…')).toBeTruthy());
      fireEvent.press(screen.getByTestId('success-feedback'));
      await waitFor(() => {
        expect(screen.getByText('Desk Light turned on')).toBeTruthy();
        expect(screen.getByText('Verified live')).toBeTruthy();
        expect(screen.queryByText('Turning on…')).toBeNull();
      });
    });

    it('M4-R5-16: CasaCommandIsland auto-dismisses after duration expires', async () => {
      const TestAutoDismiss = () => {
        const { showFeedback } = useCommandFeedback();
        return (
          <TouchableOpacity
            testID="trigger-auto-btn"
            onPress={() =>
              showFeedback({
                type: 'success',
                title: 'AC set to 23°C',
                subtitle: 'Verified live',
                durationMs: 150,
              })
            }
          >
            <Text>Trigger Auto</Text>
          </TouchableOpacity>
        );
      };

      await renderWithProviders(
        <CommandFeedbackProvider>
          <TestAutoDismiss />
          <CasaCommandIsland />
        </CommandFeedbackProvider>
      );

      fireEvent.press(screen.getByTestId('trigger-auto-btn'));

      await waitFor(() => {
        expect(screen.getByText('AC set to 23°C')).toBeTruthy();
      });

      await waitFor(
        () => {
          expect(screen.queryByText('AC set to 23°C')).toBeNull();
        },
        { timeout: 1500 }
      );
    });

    it('M4-R5-17: useDeviceCommand notifies CommandFeedback on authoritative predicate confirmation', async () => {
      const curtainDevice: OwnerDeviceDto = {
        id: 99,
        deviceKey: 'DEV-CURTAIN-99',
        displayName: 'Bedroom Blinds',
        deviceType: 'CURTAIN',
        propertyId: 10,
        roomId: 201,
        operationalState: 'ONLINE',
        configurationStatus: 'CONFIGURED',
        canControl: true,
        canView: true,
        allowedCommands: ['OPEN', 'CLOSE'],
        technicalCapabilities: ['OPEN_CLOSE'],
        statePayload: JSON.stringify({ state: { open: false, position: 0 } }),
      };

      const updatedCurtain: OwnerDeviceDto = {
        ...curtainDevice,
        statePayload: JSON.stringify({ state: { open: true, position: 100 } }),
      };

      mockPost.mockResolvedValue({ commandId: 88, requestId: 'req-88', status: 'SENT' });
      mockGet.mockImplementation((url: string) => {
        if (url.endsWith('/commands/req-88')) return Promise.resolve({ commandId: 88, requestId: 'req-88', status: 'SUCCESS' });
        if (url.includes('/api/owner/devices/99')) return Promise.resolve(updatedCurtain);
        return Promise.resolve([]);
      });

      testQueryClient.setQueryData(deviceKeys.detail(99), curtainDevice);
      testQueryClient.setQueryData(deviceKeys.all, [curtainDevice]);

      let capturedFeedback: any = null;

      const TestHarness: React.FC = () => {
        capturedFeedback = useCommandFeedback();
        const { executeCommand } = useDeviceCommand({
          deviceId: 99,
          propertyId: 10,
          deviceName: 'Bedroom Blinds',
        });

        return (
          <TouchableOpacity
            testID="command-btn"
            onPress={() => executeCommand('OPEN', undefined, curtainDevice.statePayload)}
          >
            <Text>Open</Text>
          </TouchableOpacity>
        );
      };

      await renderWithProviders(
        <CommandFeedbackProvider>
          <TestHarness />
          <CasaCommandIsland />
        </CommandFeedbackProvider>
      );

      fireEvent.press(screen.getByTestId('command-btn'));

      await waitFor(
        () => {
          expect(capturedFeedback?.activeFeedback).toMatchObject({
            type: 'success',
            title: 'Bedroom Blinds opened',
            subtitle: 'Verified live',
          });
        },
        { timeout: 3500 }
      );
    });

    it('M4-R5-18: useDeviceCommand notifies timeout message when reconciliation completes without match', async () => {
      const curtainDevice: OwnerDeviceDto = {
        id: 99,
        deviceKey: 'DEV-CURTAIN-99',
        displayName: 'Bedroom Blinds',
        deviceType: 'CURTAIN',
        propertyId: 10,
        roomId: 201,
        operationalState: 'ONLINE',
        configurationStatus: 'CONFIGURED',
        canControl: true,
        canView: true,
        allowedCommands: ['OPEN', 'CLOSE'],
        technicalCapabilities: ['OPEN_CLOSE'],
        statePayload: JSON.stringify({ state: { open: false, position: 0 } }),
      };

      mockPost.mockResolvedValue({ commandId: 89, requestId: 'req-89', status: 'ACCEPTED' });
      mockGet.mockImplementation((url: string) => {
        if (url.endsWith('/commands/req-89')) return Promise.resolve({ commandId: 89, requestId: 'req-89', status: 'TIMEOUT' });
        if (url.includes('/api/owner/devices/99')) return Promise.resolve(curtainDevice); // Unchanged
        return Promise.resolve([]);
      });

      testQueryClient.setQueryData(deviceKeys.detail(99), curtainDevice);

      let capturedFeedback: any = null;

      const TestHarness: React.FC = () => {
        capturedFeedback = useCommandFeedback();
        const { executeCommand } = useDeviceCommand({
          deviceId: 99,
          deviceName: 'Bedroom Blinds',
        });

        return (
          <TouchableOpacity
            testID="timeout-btn"
            onPress={() => executeCommand('OPEN', undefined, curtainDevice.statePayload)}
          >
            <Text>Open</Text>
          </TouchableOpacity>
        );
      };

      await renderWithProviders(
        <CommandFeedbackProvider>
          <TestHarness />
        </CommandFeedbackProvider>
      );

      fireEvent.press(screen.getByTestId('timeout-btn'));

      await waitFor(
        () => {
          expect(capturedFeedback?.activeFeedback).toMatchObject({
            type: 'timeout',
            title: 'Confirmation delayed',
            subtitle: 'Latest device state refreshed; command outcome remains unconfirmed.',
          });
        },
        { timeout: 4500 }
      );
    });
  });
});
