import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { deviceService } from '../services/device-service';
import { deviceKeys } from '../hooks/useDevices';
import {
  activeCapabilityLocks,
  isAcceptedCommandStatus,
  useDeviceCommand,
} from '../hooks/useDeviceCommand';
import { OwnerDeviceDto, parseDeviceState, parseDeviceTelemetry } from '../types/device';
import { normalizeDeviceCapabilities } from '../utils/device-capabilities';
import { DEVICE_HERO_ASPECT_RATIO } from '../components/devices/CasaDeviceHero';

jest.mock('../services/device-service', () => ({
  deviceService: {
    executeCommand: jest.fn(),
    getOwnerDeviceDetail: jest.fn(),
    getCommandStatus: jest.fn(),
  },
}));

const baseDevice: OwnerDeviceDto = {
  id: 9,
  deviceKey: 'DEV-AC-9',
  displayName: 'Master AC',
  deviceType: 'AIR_CONDITIONER',
  propertyId: 4,
  propertyName: 'Villa Oceanic',
  roomId: 2,
  roomName: 'Master Suite',
  operationalState: 'ONLINE',
  configurationStatus: 'CONFIGURED',
  canControl: true,
  canView: true,
  allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_TEMPERATURE', 'SET_MODE', 'SET_FAN_SPEED'],
  technicalCapabilities: ['POWER', 'TEMPERATURE', 'MODE', 'FAN_SPEED'],
  statePayload: JSON.stringify({ state: { power: 'ON', temperature: 23, mode: 'COOL' } }),
  latestTelemetry: JSON.stringify({ telemetry: { ambientTemperature: 24, humidity: 48 } }),
};

describe('M4-R4 authoritative backend device state', () => {
  const executeCommandMock = deviceService.executeCommand as jest.Mock;
  const getDetailMock = deviceService.getOwnerDeviceDetail as jest.Mock;
  const getCommandStatusMock = deviceService.getCommandStatus as jest.Mock;
  let queryClient: QueryClient;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    activeCapabilityLocks.clear();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: Infinity },
        mutations: { retry: false },
      },
    });
  });

  afterEach(() => {
    activeCapabilityLocks.clear();
    queryClient.clear();
    jest.useRealTimers();
  });

  it('unwraps the backend state and telemetry envelopes without losing typed values', () => {
    const state = parseDeviceState(
      JSON.stringify({
        state: {
          power: 'ON',
          temperature: 25,
          mode: 'COOL',
          fanSpeed: 'HIGH',
          brightness: 72,
          position: 40,
          open: true,
        },
        requestId: 'request-metadata-is-not-device-state',
      })
    );
    const telemetry = parseDeviceTelemetry(
      JSON.stringify({ telemetry: { ambientTemperature: 24.5, humidity: 51, gasPpm: 7 } })
    );

    expect(state).toMatchObject({
      isOn: true,
      isOpen: true,
      targetTemperature: 25,
      mode: 'COOL',
      fanSpeed: 'HIGH',
      brightness: 72,
      position: 40,
    });
    expect(telemetry).toMatchObject({ ambientTemperature: 24.5, humidity: 51, gasPpm: 7 });

    const caps = normalizeDeviceCapabilities({
      ...baseDevice,
      statePayload: JSON.stringify({ state: { power: 'ON', temperature: 25, mode: 'COOL', fanSpeed: 'HIGH' } }),
      latestTelemetry: JSON.stringify({ telemetry: { ambientTemperature: 24.5, humidity: 51 } }),
    });
    expect(caps).toMatchObject({
      isOn: true,
      targetTemperature: 25,
      currentMode: 'COOL',
      currentFanSpeed: 'HIGH',
      ambientTemperature: 24.5,
    });
  });

  it('continues to support legitimate flat payloads', () => {
    expect(parseDeviceState(JSON.stringify({ isOn: true, targetTemperature: 22, position: 60 }))).toMatchObject({
      isOn: true,
      targetTemperature: 22,
      position: 60,
    });
    expect(parseDeviceTelemetry(JSON.stringify({ ambientTemperature: 21, humidity: 45 }))).toMatchObject({
      ambientTemperature: 21,
      humidity: 45,
    });
  });

  it.each(['PENDING', 'SENT'] as const)(
    'releases an accepted %s command before authoritative state reconciliation completes',
    async (status) => {
      const updatedDevice: OwnerDeviceDto = {
        ...baseDevice,
        statePayload: JSON.stringify({ state: { power: 'ON', temperature: 25, mode: 'COOL' } }),
      };
      executeCommandMock.mockResolvedValue({ commandId: 70, requestId: 'cmd-70', status });
      getCommandStatusMock.mockResolvedValue({ commandId: 70, requestId: 'cmd-70', status: 'SUCCESS' });
      getDetailMock.mockResolvedValue(updatedDevice);

      queryClient.setQueryData(deviceKeys.detail(baseDevice.id), baseDevice);
      queryClient.setQueryData(deviceKeys.all, [baseDevice]);
      queryClient.setQueryData(deviceKeys.byProperty(baseDevice.propertyId), [baseDevice]);
      queryClient.setQueryData(deviceKeys.byRoom(baseDevice.roomId!), [baseDevice]);

      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      );
      const { result, unmount } = await renderHook(
        () => useDeviceCommand({ deviceId: 9, propertyId: 4, roomId: 2 }),
        { wrapper }
      );

      await act(async () => {
        await result.current.executeCommand('SET_TEMPERATURE', { temperature: 25 }, baseDevice.statePayload);
      });
      expect(result.current.isUpdating).toBe(false);
      expect(activeCapabilityLocks.size).toBe(0);

      await waitFor(() => expect(getDetailMock).toHaveBeenCalledWith(9));
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      expect(
        queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(9))?.statePayload
      ).toContain('"temperature":25');
      expect(
        queryClient.getQueryData<OwnerDeviceDto[]>(deviceKeys.all)?.[0].statePayload
      ).toContain('"temperature":25');
      expect(
        queryClient.getQueryData<OwnerDeviceDto[]>(deviceKeys.byProperty(4))?.[0].statePayload
      ).toContain('"temperature":25');
      expect(
        queryClient.getQueryData<OwnerDeviceDto[]>(deviceKeys.byRoom(2))?.[0].statePayload
      ).toContain('"temperature":25');
      expect(result.current.noticeMessage).toBeNull();

      unmount();
    }
  );

  it('dispatches a temperature stepper command immediately without the old debounce delay', async () => {
    executeCommandMock.mockResolvedValue({
      commandId: 71,
      requestId: 'cmd-71',
      status: 'PENDING',
    });

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result, unmount } = await renderHook(
      () => useDeviceCommand({ deviceId: baseDevice.id, propertyId: baseDevice.propertyId }),
      { wrapper }
    );

    act(() => {
      result.current.executeDebouncedTemperature(24, baseDevice.statePayload);
    });

    expect(executeCommandMock).toHaveBeenCalledWith(
      baseDevice.id,
      'SET_TEMPERATURE',
      { temperature: 24 },
      expect.objectContaining({ mark: expect.any(Function), finish: expect.any(Function) }),
    );
    unmount();
  });

  it('accepts all backend in-flight statuses and rejects terminal failures', () => {
    expect(isAcceptedCommandStatus('ACCEPTED')).toBe(true);
    expect(isAcceptedCommandStatus('PENDING')).toBe(true);
    expect(isAcceptedCommandStatus('SENT')).toBe(true);
    expect(isAcceptedCommandStatus('SUCCESS')).toBe(true);
    expect(isAcceptedCommandStatus('FAILED')).toBe(false);
    expect(isAcceptedCommandStatus('TIMEOUT')).toBe(false);
  });

  it('keeps the device hero at the approved landscape proportion', () => {
    expect(DEVICE_HERO_ASPECT_RATIO).toBeGreaterThanOrEqual(1.7);
    expect(DEVICE_HERO_ASPECT_RATIO).toBeLessThanOrEqual(1.75);
  });
});
