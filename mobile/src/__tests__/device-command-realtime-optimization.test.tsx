import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { deviceService } from '../services/device-service';
import { buildExpectedStatePredicate, useDeviceCommand, activeCapabilityLocks } from '../hooks/useDeviceCommand';
import { realtimeClient } from '../realtime/realtime-client';
import { OwnerDeviceDto } from '../types/device';
import { deviceKeys } from '../state/device-keys';

const mockNotifyCommandSuccess = jest.fn();
const mockNotifyCommandError = jest.fn();

jest.mock('../services/device-service', () => ({
  deviceService: {
    executeCommand: jest.fn(),
    getCommandStatus: jest.fn(),
    getOwnerDeviceDetail: jest.fn(),
  },
}));

jest.mock('../components/feedback/CommandFeedbackContext', () => ({
  useCommandFeedback: () => ({
    notifyCommandSuccess: mockNotifyCommandSuccess,
    notifyCommandError: mockNotifyCommandError,
    notifyCommandTimeout: jest.fn(),
  }),
}));

const baseDevice: OwnerDeviceDto = {
  id: 9,
  deviceKey: 'local-device-9',
  displayName: 'Test device',
  deviceType: 'CURTAIN',
  propertyId: 4,
  roomId: 2,
  configurationStatus: 'CONFIGURED',
  operationalState: 'ONLINE',
  technicalCapabilities: ['SET_POSITION'],
  canView: true,
  canControl: true,
  allowedCommands: ['SET_POSITION'],
  statePayload: JSON.stringify({ position: 0 }),
};

function makeWrapper(queryClient: QueryClient) {
  function QueryClientTestWrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  }
  return QueryClientTestWrapper;
}

describe('Owner Mobile real-time device command optimization', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    activeCapabilityLocks.clear();
    (realtimeClient as unknown as { setStatus: (status: 'DISCONNECTED') => void }).setStatus('DISCONNECTED');
    (deviceService.getCommandStatus as jest.Mock).mockImplementation((_deviceId: number, requestId: string) => ({
      commandId: 1,
      requestId,
      status: 'SENT',
    }));
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    activeCapabilityLocks.clear();
    (realtimeClient as unknown as { setStatus: (status: 'DISCONNECTED') => void }).setStatus('DISCONNECTED');
  });

  it('shows an immediate display-only optimistic value, then reconciles only on correlated terminal SSE', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = makeWrapper(queryClient);
    let acceptCommand!: (value: { requestId: string; status: string }) => void;
    (deviceService.executeCommand as jest.Mock).mockImplementation(() => new Promise((resolve) => { acceptCommand = resolve; }));
    (deviceService.getOwnerDeviceDetail as jest.Mock).mockResolvedValue({
      ...baseDevice,
      statePayload: JSON.stringify({ position: 40 }),
    });
    expect(buildExpectedStatePredicate('SET_POSITION', { position: 40 }, baseDevice.statePayload)({
      ...baseDevice,
      statePayload: JSON.stringify({ position: 40 }),
    })).toBe(true);
    queryClient.setQueryData(deviceKeys.detail(9), baseDevice);

    const { result, unmount } = await renderHook(() => useDeviceCommand({ deviceId: 9 }), { wrapper });
    let command!: Promise<void>;
    await act(async () => {
      command = result.current.executeCommand('SET_POSITION', { position: 40 }, baseDevice.statePayload);
      await Promise.resolve();
    });

    expect(result.current.optimisticCommands).toEqual(expect.arrayContaining([
      expect.objectContaining({ capabilityCode: 'SET_POSITION', parameters: { position: 40 }, phase: 'OPTIMISTIC' }),
    ]));
    expect(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(9))?.statePayload).toBe(baseDevice.statePayload);
    await act(async () => { acceptCommand({ requestId: 'mobile-req-1', status: 'SENT' }); await Promise.resolve(); });
    await waitFor(() => expect(deviceService.getCommandStatus).toHaveBeenCalledWith(9, 'mobile-req-1', expect.any(AbortSignal)));
    expect(deviceService.getOwnerDeviceDetail).not.toHaveBeenCalled();

    await act(async () => {
      realtimeClient._emitMockEvent('DEVICE_COMMAND_SUCCESS', {
        requestId: 'mobile-req-1', deviceId: 9, status: 'SUCCESS', completedAt: new Date().toISOString(),
      });
      await command;
    });

    await waitFor(() => expect(deviceService.getOwnerDeviceDetail).toHaveBeenCalledTimes(1));
    expect(deviceService.getCommandStatus).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(9))?.statePayload).toContain('40'));
    expect(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(9))?.statePayload).toContain('40');
    expect(result.current.optimisticCommands).toHaveLength(0);
    unmount();
    queryClient.clear();
  });

  it('lets connected terminal SSE confirm without an eager status GET while detail reconciliation is slow', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = makeWrapper(queryClient);
    let resolveDetail!: (device: OwnerDeviceDto) => void;
    (deviceService.executeCommand as jest.Mock).mockResolvedValue({ requestId: 'curtain-fast-40', status: 'SENT' });
    (deviceService.getCommandStatus as jest.Mock).mockImplementation(() => new Promise(() => undefined));
    (deviceService.getOwnerDeviceDetail as jest.Mock).mockImplementation(() => new Promise((resolve) => { resolveDetail = resolve; }));
    queryClient.setQueryData(deviceKeys.detail(9), baseDevice);
    queryClient.setQueryData(deviceKeys.all, [baseDevice]);
    (realtimeClient as unknown as { setStatus: (status: 'CONNECTED') => void }).setStatus('CONNECTED');

    const { result, unmount } = await renderHook(() => useDeviceCommand({ deviceId: 9 }), { wrapper });
    let command!: Promise<void>;
    await act(async () => {
      command = result.current.executeCommand('SET_POSITION', { position: 40 }, baseDevice.statePayload);
      await Promise.resolve();
    });
    expect(deviceService.getCommandStatus).not.toHaveBeenCalled();
    await act(async () => {
      realtimeClient._emitMockEvent('DEVICE_COMMAND_SUCCESS', {
        requestId: 'curtain-fast-40', deviceId: 9, status: 'SUCCESS',
      });
      await command;
    });

    await waitFor(() => expect(deviceService.getOwnerDeviceDetail).toHaveBeenCalledTimes(1));
    expect(mockNotifyCommandSuccess).toHaveBeenCalledTimes(1);
    expect(deviceService.getCommandStatus).not.toHaveBeenCalled();
    expect(result.current.isUpdating).toBe(false);
    expect(activeCapabilityLocks.has('9:CURTAIN_POSITION')).toBe(false);
    expect(JSON.parse(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(9))!.statePayload!).position).toBe(40);
    expect(JSON.parse(queryClient.getQueryData<OwnerDeviceDto[]>(deviceKeys.all)![0].statePayload!).position).toBe(40);

    // A lagging background snapshot must not overwrite the terminal command
    // projection or produce a second, contradictory failure notification.
    await act(async () => {
      resolveDetail({ ...baseDevice, statePayload: JSON.stringify({ position: 0 }) });
      await Promise.resolve();
    });
    expect(JSON.parse(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(9))!.statePayload!).position).toBe(40);
    expect(mockNotifyCommandError).not.toHaveBeenCalled();
    expect(mockNotifyCommandSuccess).toHaveBeenCalledTimes(1);
    unmount();
    queryClient.clear();
    (realtimeClient as unknown as { setStatus: (status: 'DISCONNECTED') => void }).setStatus('DISCONNECTED');
  });

  it.each([
    {
      label: 'Light ON/OFF/ON/OFF/ON',
      device: {
        ...baseDevice,
        deviceType: 'LIGHT',
        technicalCapabilities: ['POWER'],
        allowedCommands: ['TURN_ON', 'TURN_OFF'],
        statePayload: JSON.stringify({ isOn: false }),
      } as OwnerDeviceDto,
      actions: [
        ['TURN_ON', undefined], ['TURN_OFF', undefined], ['TURN_ON', undefined],
        ['TURN_OFF', undefined], ['TURN_ON', undefined],
      ] as const,
      finalState: { isOn: true },
    },
    {
      label: 'Curtain 20/70/40',
      device: baseDevice,
      actions: [
        ['SET_POSITION', { position: 20 }], ['SET_POSITION', { position: 70 }], ['SET_POSITION', { position: 40 }],
      ] as const,
      finalState: { position: 40 },
    },
    {
      label: 'AC 22/24/23',
      device: {
        ...baseDevice,
        deviceType: 'AIR_CONDITIONER',
        technicalCapabilities: ['TEMPERATURE'],
        allowedCommands: ['SET_TEMPERATURE'],
        statePayload: JSON.stringify({ temperature: 21 }),
      } as OwnerDeviceDto,
      actions: [
        ['SET_TEMPERATURE', { temperature: 22 }], ['SET_TEMPERATURE', { temperature: 24 }],
        ['SET_TEMPERATURE', { temperature: 23 }],
      ] as const,
      finalState: { temperature: 23 },
    },
  ])('POSTs every deliberate same-capability intent immediately: $label', async ({ device, actions, finalState }) => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = makeWrapper(queryClient);
    (realtimeClient as unknown as { setStatus: (status: 'CONNECTED') => void }).setStatus('CONNECTED');
    const execute = deviceService.executeCommand as jest.Mock;
    const requestIds = actions.map((_, index) => `concurrent-${index + 1}`);
    requestIds.forEach((requestId, index) => execute.mockResolvedValueOnce({ requestId, status: 'SENT' }));
    (deviceService.getCommandStatus as jest.Mock).mockImplementation(() => new Promise(() => undefined));
    (deviceService.getOwnerDeviceDetail as jest.Mock).mockImplementation(() => new Promise(() => undefined));
    queryClient.setQueryData(deviceKeys.detail(9), device);

    const { result, unmount } = await renderHook(() => useDeviceCommand({ deviceId: 9 }), { wrapper });
    const commands: Promise<void>[] = [];
    await act(async () => {
      actions.forEach(([capability, parameters]) => {
        commands.push(result.current.executeCommand(capability, parameters ?? undefined, device.statePayload));
      });
      for (let index = 0; index < actions.length + 1; index += 1) await Promise.resolve();
    });

    // Every POST must begin while all prior requests are still nonterminal.
    expect(execute).toHaveBeenCalledTimes(actions.length);
    expect(activeCapabilityLocks.size).toBe(1);
    expect(result.current.isUpdating).toBe(true);
    expect(deviceService.getCommandStatus).not.toHaveBeenCalled();
    expect(result.current.optimisticCommands).toHaveLength(1);
    expect(result.current.optimisticCommand?.sequence).toBeGreaterThan(0);

    const terminalOrder = [...requestIds].reverse();
    await act(async () => {
      terminalOrder.forEach((requestId) => {
        realtimeClient._emitMockEvent('DEVICE_COMMAND_SUCCESS', { requestId, deviceId: 9, status: 'SUCCESS' });
      });
      await Promise.all(commands);
    });

    expect(result.current.isUpdating).toBe(false);
    expect(result.current.optimisticCommands).toHaveLength(0);
    expect(activeCapabilityLocks.size).toBe(0);
    expect(deviceService.getCommandStatus).not.toHaveBeenCalled();
    expect(JSON.parse(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(9))!.statePayload!)).toMatchObject(finalState);
    unmount();
    queryClient.clear();
  });

  it('dispatches five successive Light intents before prior detail refreshes finish', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = makeWrapper(queryClient);
    const lightDevice: OwnerDeviceDto = {
      ...baseDevice,
      deviceType: 'LIGHT',
      technicalCapabilities: ['POWER'],
      allowedCommands: ['TURN_ON', 'TURN_OFF'],
      statePayload: JSON.stringify({ isOn: false }),
    };
    const execute = deviceService.executeCommand as jest.Mock;
    const detail = deviceService.getOwnerDeviceDetail as jest.Mock;
    const detailResolvers: ((device: OwnerDeviceDto) => void)[] = [];
    mockNotifyCommandSuccess.mockReturnValue(new Promise<void>(() => undefined));
    execute
      .mockResolvedValueOnce({ requestId: 'light-1', status: 'SUCCESS' })
      .mockResolvedValueOnce({ requestId: 'light-2', status: 'SUCCESS' })
      .mockResolvedValueOnce({ requestId: 'light-3', status: 'SUCCESS' })
      .mockResolvedValueOnce({ requestId: 'light-4', status: 'SUCCESS' })
      .mockResolvedValueOnce({ requestId: 'light-5', status: 'SUCCESS' });
    detail.mockImplementation(() => new Promise<OwnerDeviceDto>((resolve) => detailResolvers.push(resolve)));
    queryClient.setQueryData(deviceKeys.detail(9), lightDevice);
    const disconnectSpy = jest.spyOn(realtimeClient, 'disconnect');
    const connectSpy = jest.spyOn(realtimeClient, 'connect');

    const { result, unmount } = await renderHook(() => useDeviceCommand({ deviceId: 9 }), { wrapper });
    let first!: Promise<void>;
    let second!: Promise<void>;
    let third!: Promise<void>;
    let fourth!: Promise<void>;
    let fifth!: Promise<void>;
    await act(async () => {
      first = result.current.executeCommand('TURN_ON', undefined, lightDevice.statePayload);
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(detail).toHaveBeenCalledTimes(1));
    await act(async () => { await first; });
    expect(activeCapabilityLocks.has('9:POWER')).toBe(false);
    expect(result.current.isUpdating).toBe(false);

    await act(async () => {
      second = result.current.executeCommand('TURN_OFF', undefined, lightDevice.statePayload);
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(detail).toHaveBeenCalledTimes(2));
    await act(async () => { await second; });
    await act(async () => {
      third = result.current.executeCommand('TURN_ON', undefined, lightDevice.statePayload);
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(detail).toHaveBeenCalledTimes(3));
    await act(async () => { await third; });
    await act(async () => {
      fourth = result.current.executeCommand('TURN_OFF', undefined, lightDevice.statePayload);
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(detail).toHaveBeenCalledTimes(4));
    await act(async () => { await fourth; });
    await act(async () => {
      fifth = result.current.executeCommand('TURN_ON', undefined, lightDevice.statePayload);
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(detail).toHaveBeenCalledTimes(5));
    await act(async () => { await fifth; });

    expect(execute).toHaveBeenCalledTimes(5);
    expect(deviceService.getCommandStatus).not.toHaveBeenCalled();
    expect(activeCapabilityLocks.has('9:POWER')).toBe(false);
    expect(result.current.isUpdating).toBe(false);
    expect(result.current.optimisticCommands).toHaveLength(0);
    expect(JSON.parse(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(9))!.statePayload!).isOn).toBe(true);
    expect(connectSpy).not.toHaveBeenCalled();
    expect(disconnectSpy).not.toHaveBeenCalled();

    const state = (isOn: boolean): OwnerDeviceDto => ({
      ...lightDevice,
      statePayload: JSON.stringify({ isOn }),
    });
    await act(async () => {
      detailResolvers[4](state(true));
      detailResolvers[3](state(false));
      detailResolvers[2](state(true));
      detailResolvers[1](state(false));
      detailResolvers[0](state(false));
      await Promise.resolve();
    });
    await waitFor(() => expect(JSON.parse(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(9))!.statePayload!).isOn).toBe(true));
    expect(JSON.parse(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(9))!.statePayload!).isOn).toBe(true);
    expect(result.current.optimisticCommands).toHaveLength(0);

    connectSpy.mockRestore();
    disconnectSpy.mockRestore();
    unmount();
    queryClient.clear();
  });

  it('keeps command two and three ahead of deferred detail and Activity work', async () => {
    jest.useFakeTimers();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = makeWrapper(queryClient);
    const lightDevice: OwnerDeviceDto = {
      ...baseDevice,
      deviceType: 'LIGHT',
      propertyId: 4,
      roomId: 2,
      technicalCapabilities: ['POWER'],
      allowedCommands: ['TURN_ON', 'TURN_OFF'],
      statePayload: JSON.stringify({ isOn: false }),
    };
    (deviceService.executeCommand as jest.Mock)
      .mockResolvedValueOnce({ requestId: 'clean-hot-path-1', status: 'SUCCESS' })
      .mockResolvedValueOnce({ requestId: 'clean-hot-path-2', status: 'SUCCESS' })
      .mockResolvedValueOnce({ requestId: 'clean-hot-path-3', status: 'SUCCESS' });
    (deviceService.getOwnerDeviceDetail as jest.Mock).mockImplementation(() => new Promise(() => undefined));
    queryClient.setQueryData(deviceKeys.detail(9), lightDevice);
    queryClient.setQueryData(deviceKeys.byProperty(4), [lightDevice]);

    const { result, unmount } = await renderHook(() => useDeviceCommand({
      deviceId: 9,
      propertyId: 4,
      roomId: 2,
    }), { wrapper });

    await act(async () => {
      await result.current.executeCommand('TURN_ON', undefined, lightDevice.statePayload);
      await result.current.executeCommand('TURN_OFF', undefined, lightDevice.statePayload);
      await result.current.executeCommand('TURN_ON', undefined, lightDevice.statePayload);
    });

    expect(deviceService.executeCommand).toHaveBeenCalledTimes(3);
    expect(deviceService.getOwnerDeviceDetail).not.toHaveBeenCalled();
    expect(activeCapabilityLocks.has('9:POWER')).toBe(false);
    expect(JSON.parse(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(9))!.statePayload!).isOn).toBe(true);

    unmount();
    queryClient.clear();
    jest.useRealTimers();
  });

  it('submits five Curtain slider values without waiting for prior state reads', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = makeWrapper(queryClient);
    const execute = deviceService.executeCommand as jest.Mock;
    const detail = deviceService.getOwnerDeviceDetail as jest.Mock;
    const detailResolvers: ((device: OwnerDeviceDto) => void)[] = [];
    execute
      .mockResolvedValueOnce({ requestId: 'curtain-20', status: 'SUCCESS' })
      .mockResolvedValueOnce({ requestId: 'curtain-70', status: 'SUCCESS' })
      .mockResolvedValueOnce({ requestId: 'curtain-40', status: 'SUCCESS' })
      .mockResolvedValueOnce({ requestId: 'curtain-80', status: 'SUCCESS' })
      .mockResolvedValueOnce({ requestId: 'curtain-30', status: 'SUCCESS' });
    detail.mockImplementation(() => new Promise<OwnerDeviceDto>((resolve) => detailResolvers.push(resolve)));
    queryClient.setQueryData(deviceKeys.detail(9), baseDevice);

    const { result, unmount } = await renderHook(() => useDeviceCommand({ deviceId: 9 }), { wrapper });
    let first!: Promise<void>;
    let second!: Promise<void>;
    let third!: Promise<void>;
    let fourth!: Promise<void>;
    let fifth!: Promise<void>;
    await act(async () => {
      first = result.current.executeCommand('SET_POSITION', { position: 20 }, baseDevice.statePayload);
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(detail).toHaveBeenCalledTimes(1));
    await act(async () => { await first; });
    await act(async () => {
      second = result.current.executeCommand('SET_POSITION', { position: 70 }, baseDevice.statePayload);
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(detail).toHaveBeenCalledTimes(2));
    await act(async () => { await second; });
    await act(async () => {
      third = result.current.executeCommand('SET_POSITION', { position: 40 }, baseDevice.statePayload);
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(detail).toHaveBeenCalledTimes(3));
    await act(async () => { await third; });
    await act(async () => {
      fourth = result.current.executeCommand('SET_POSITION', { position: 80 }, baseDevice.statePayload);
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(detail).toHaveBeenCalledTimes(4));
    await act(async () => { await fourth; });
    await act(async () => {
      fifth = result.current.executeCommand('SET_POSITION', { position: 30 }, baseDevice.statePayload);
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(detail).toHaveBeenCalledTimes(5));
    await act(async () => { await fifth; });
    expect(execute).toHaveBeenCalledTimes(5);
    expect(deviceService.getCommandStatus).not.toHaveBeenCalled();
    expect(activeCapabilityLocks.has('9:CURTAIN_POSITION')).toBe(false);
    expect(detail).toHaveBeenCalledTimes(5);
    expect(JSON.parse(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(9))!.statePayload!).position).toBe(30);

    await act(async () => {
      detailResolvers[4]({ ...baseDevice, statePayload: JSON.stringify({ position: 30 }) });
      detailResolvers[3]({ ...baseDevice, statePayload: JSON.stringify({ position: 80 }) });
      detailResolvers[2]({ ...baseDevice, statePayload: JSON.stringify({ position: 40 }) });
      detailResolvers[1]({ ...baseDevice, statePayload: JSON.stringify({ position: 70 }) });
      detailResolvers[0]({ ...baseDevice, statePayload: JSON.stringify({ position: 20 }) });
      await Promise.resolve();
    });
    await waitFor(() => expect(JSON.parse(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(9))!.statePayload!).position).toBe(30));
    expect(JSON.parse(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(9))!.statePayload!).position).toBe(30);
    expect(result.current.optimisticCommands).toHaveLength(0);
    unmount();
    queryClient.clear();
  });

  it('keeps five successive AC temperature steps dispatchable while earlier reads are pending', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = makeWrapper(queryClient);
    const acDevice: OwnerDeviceDto = {
      ...baseDevice,
      deviceType: 'AIR_CONDITIONER',
      technicalCapabilities: ['TEMPERATURE'],
      allowedCommands: ['SET_TEMPERATURE'],
      statePayload: JSON.stringify({ temperature: 21 }),
    };
    const execute = deviceService.executeCommand as jest.Mock;
    const detail = deviceService.getOwnerDeviceDetail as jest.Mock;
    const detailResolvers: ((device: OwnerDeviceDto) => void)[] = [];
    execute
      .mockResolvedValueOnce({ requestId: 'ac-22', status: 'SUCCESS' })
      .mockResolvedValueOnce({ requestId: 'ac-24', status: 'SUCCESS' })
      .mockResolvedValueOnce({ requestId: 'ac-23', status: 'SUCCESS' })
      .mockResolvedValueOnce({ requestId: 'ac-25', status: 'SUCCESS' })
      .mockResolvedValueOnce({ requestId: 'ac-21', status: 'SUCCESS' });
    detail.mockImplementation(() => new Promise<OwnerDeviceDto>((resolve) => detailResolvers.push(resolve)));
    queryClient.setQueryData(deviceKeys.detail(9), acDevice);

    const { result, unmount } = await renderHook(() => useDeviceCommand({ deviceId: 9 }), { wrapper });
    await act(async () => {
      result.current.executeDebouncedTemperature(22, acDevice.statePayload);
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(detail).toHaveBeenCalledTimes(1));
    await act(async () => {
      result.current.executeDebouncedTemperature(24, acDevice.statePayload);
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(detail).toHaveBeenCalledTimes(2));
    await act(async () => {
      result.current.executeDebouncedTemperature(23, acDevice.statePayload);
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(detail).toHaveBeenCalledTimes(3));
    await act(async () => {
      result.current.executeDebouncedTemperature(25, acDevice.statePayload);
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(detail).toHaveBeenCalledTimes(4));
    await act(async () => {
      result.current.executeDebouncedTemperature(21, acDevice.statePayload);
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(detail).toHaveBeenCalledTimes(5));

    expect(execute).toHaveBeenCalledTimes(5);
    expect(execute).toHaveBeenNthCalledWith(1, 9, 'SET_TEMPERATURE', { temperature: 22 }, expect.any(Object));
    expect(execute).toHaveBeenNthCalledWith(2, 9, 'SET_TEMPERATURE', { temperature: 24 }, expect.any(Object));
    expect(execute).toHaveBeenNthCalledWith(3, 9, 'SET_TEMPERATURE', { temperature: 23 }, expect.any(Object));
    expect(execute).toHaveBeenNthCalledWith(4, 9, 'SET_TEMPERATURE', { temperature: 25 }, expect.any(Object));
    expect(execute).toHaveBeenNthCalledWith(5, 9, 'SET_TEMPERATURE', { temperature: 21 }, expect.any(Object));
    expect(deviceService.getCommandStatus).not.toHaveBeenCalled();
    expect(activeCapabilityLocks.has('9:SET_TEMPERATURE')).toBe(false);
    expect(detail).toHaveBeenCalledTimes(5);
    expect(JSON.parse(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(9))!.statePayload!).temperature).toBe(21);

    await act(async () => {
      detailResolvers[4]({ ...acDevice, statePayload: JSON.stringify({ temperature: 21 }) });
      detailResolvers[3]({ ...acDevice, statePayload: JSON.stringify({ temperature: 25 }) });
      detailResolvers[2]({ ...acDevice, statePayload: JSON.stringify({ temperature: 23 }) });
      detailResolvers[1]({ ...acDevice, statePayload: JSON.stringify({ temperature: 24 }) });
      detailResolvers[0]({ ...acDevice, statePayload: JSON.stringify({ temperature: 22 }) });
      await Promise.resolve();
    });
    await waitFor(() => expect(JSON.parse(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(9))!.statePayload!).temperature).toBe(21));
    unmount();
    queryClient.clear();
  });

  it('correlates concurrent same-capability waiters independently and protects the latest intent from stale failure', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = makeWrapper(queryClient);
    const execute = deviceService.executeCommand as jest.Mock;
    (realtimeClient as unknown as { setStatus: (status: 'CONNECTED') => void }).setStatus('CONNECTED');
    execute
      .mockResolvedValueOnce({ requestId: 'mobile-req-20', status: 'SENT' })
      .mockResolvedValueOnce({ requestId: 'mobile-req-70', status: 'SENT' });
    (deviceService.getOwnerDeviceDetail as jest.Mock)
      .mockResolvedValueOnce({ ...baseDevice, statePayload: JSON.stringify({ position: 20 }) })
      .mockResolvedValueOnce({ ...baseDevice, statePayload: JSON.stringify({ position: 70 }) });
    queryClient.setQueryData(deviceKeys.detail(9), baseDevice);

    const { result, unmount } = await renderHook(() => useDeviceCommand({ deviceId: 9 }), { wrapper });
    let first!: Promise<void>;
    let second!: Promise<void>;
    await act(async () => {
      first = result.current.executeCommand('SET_POSITION', { position: 20 }, baseDevice.statePayload);
      second = result.current.executeCommand('SET_POSITION', { position: 70 }, baseDevice.statePayload);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(execute).toHaveBeenCalledTimes(2);
    expect(deviceService.getCommandStatus).not.toHaveBeenCalled();
    expect(result.current.optimisticCommands.at(-1)?.parameters?.position).toBe(70);

    await act(async () => {
      realtimeClient._emitMockEvent('DEVICE_COMMAND_SUCCESS', { requestId: 'mobile-req-70', deviceId: 9, status: 'SUCCESS' });
      await second;
    });
    await act(async () => {
      realtimeClient._emitMockEvent('DEVICE_COMMAND_FAILED', {
        requestId: 'mobile-req-20', deviceId: 9, status: 'FAILED', failureCode: 'DEVICE_NO_ACK',
      });
      await first;
    });

    expect(result.current.optimisticCommands).toHaveLength(0);
    expect(result.current.noticeMessage).toBeNull();
    expect(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(9))?.statePayload).toContain('70');
    expect(mockNotifyCommandError).not.toHaveBeenCalled();
    (realtimeClient as unknown as { setStatus: (status: 'DISCONNECTED') => void }).setStatus('DISCONNECTED');
    unmount();
    queryClient.clear();
  });

  it('keeps confirmation timeout neutral and reconciles a matching canonical telemetry state', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = makeWrapper(queryClient);
    const onError = jest.fn();
    (deviceService.executeCommand as jest.Mock).mockResolvedValue({ requestId: 'mobile-timeout-40', status: 'SENT' });
    (deviceService.getCommandStatus as jest.Mock).mockResolvedValue({
      commandId: 41, requestId: 'mobile-timeout-40', status: 'TIMEOUT', failureCode: 'TTL_EXPIRED',
    });
    (deviceService.getOwnerDeviceDetail as jest.Mock).mockResolvedValue({
      ...baseDevice,
      statePayload: JSON.stringify({ position: 40 }),
    });
    queryClient.setQueryData(deviceKeys.detail(9), baseDevice);

    const { result, unmount } = await renderHook(() => useDeviceCommand({ deviceId: 9, onError }), { wrapper });
    await act(async () => {
      await result.current.executeCommand('SET_POSITION', { position: 40 }, baseDevice.statePayload);
    });

    expect(deviceService.getOwnerDeviceDetail).toHaveBeenCalledTimes(1);
    expect(result.current.noticeMessage).toContain('command outcome remains unconfirmed');
    expect(result.current.noticeMessage).not.toMatch(/failed|could not complete|TTL_EXPIRED/i);
    expect(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(9))?.statePayload).toContain('40');
    expect(onError).not.toHaveBeenCalled();
    unmount();
    queryClient.clear();
  });
});
