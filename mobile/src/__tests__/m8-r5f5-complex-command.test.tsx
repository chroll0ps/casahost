import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { deviceService } from '../services/device-service';
import { activeCapabilityLocks, useDeviceCommand } from '../hooks/useDeviceCommand';
import { OwnerDeviceDto } from '../types/device';

jest.mock('../services/device-service', () => ({
  deviceService: {
    executeCommand: jest.fn(),
    getOwnerDeviceDetail: jest.fn(),
    getCommandStatus: jest.fn(),
  },
}));

describe('M8-R5F.5 independent complex device commands', () => {
  const executeCommandMock = deviceService.executeCommand as jest.Mock;
  const getDetailMock = deviceService.getOwnerDeviceDetail as jest.Mock;
  const getCommandStatusMock = deviceService.getCommandStatus as jest.Mock;
  let queryClient: QueryClient;

  const ac: OwnerDeviceDto = {
    id: 901,
    deviceKey: 'DEV-AC-901',
    displayName: 'Bedroom AC',
    deviceType: 'AIR_CONDITIONER',
    propertyId: 4,
    roomId: 2,
    roomName: 'Bedroom',
    operationalState: 'ONLINE',
    configurationStatus: 'CONFIGURED',
    canControl: true,
    canView: true,
    allowedCommands: ['SET_TEMPERATURE', 'SET_MODE', 'SET_FAN_SPEED'],
    technicalCapabilities: ['TEMPERATURE', 'MODE', 'FAN_SPEED'],
    statePayload: JSON.stringify({ state: { temperature: 22, mode: 'COOL', fanSpeed: 'AUTO' } }),
  };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    activeCapabilityLocks.clear();
    getCommandStatusMock.mockImplementation((_deviceId: number, requestId: string) => ({
      commandId: 1,
      requestId,
      status: 'SUCCESS',
    }));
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

  it('publishes and reconciles temperature, mode, and fan without ACK-gating one behind the other', async () => {
    const updated: OwnerDeviceDto = {
      ...ac,
      statePayload: JSON.stringify({ state: { temperature: 25, mode: 'HEAT', fanSpeed: 'HIGH' } }),
    };
    executeCommandMock
      .mockResolvedValueOnce({ commandId: 1, requestId: 'temperature-request', status: 'PENDING' })
      .mockResolvedValueOnce({ commandId: 2, requestId: 'mode-request', status: 'PENDING' })
      .mockResolvedValueOnce({ commandId: 3, requestId: 'fan-request', status: 'PENDING' });
    getDetailMock.mockResolvedValue(updated);

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result, unmount } = await renderHook(
      () => useDeviceCommand({ deviceId: ac.id, propertyId: ac.propertyId, roomId: ac.roomId }),
      { wrapper },
    );

    await act(async () => {
      await Promise.all([
        result.current.executeCommand('SET_TEMPERATURE', { temperature: 25 }, ac.statePayload),
        result.current.executeCommand('SET_MODE', { mode: 'HEAT' }, ac.statePayload),
        result.current.executeCommand('SET_FAN_SPEED', { fanSpeed: 'HIGH' }, ac.statePayload),
      ]);
    });

    expect(executeCommandMock).toHaveBeenCalledTimes(3);
    expect(result.current.isUpdating).toBe(false);
    expect(activeCapabilityLocks.size).toBe(0);

    await waitFor(() => expect(getDetailMock).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(activeCapabilityLocks.size).toBe(0));
    expect(result.current.isUpdating).toBe(false);

    unmount();
  });
});
