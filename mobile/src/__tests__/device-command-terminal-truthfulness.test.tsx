import React from 'react';
import { act, renderHook } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { deviceService } from '../services/device-service';
import { useDeviceCommand, activeCapabilityLocks } from '../hooks/useDeviceCommand';
import { realtimeClient } from '../realtime/realtime-client';

jest.mock('../services/device-service', () => ({
  deviceService: {
    executeCommand: jest.fn(),
    getCommandStatus: jest.fn(),
    getOwnerDeviceDetail: jest.fn(),
  },
}));

describe('device command terminal truthfulness', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    activeCapabilityLocks.clear();
    (realtimeClient as unknown as { setStatus: (status: 'DISCONNECTED') => void }).setStatus('DISCONNECTED');
  });

  it('does not read matching old device state or report success after a failed correlated command', async () => {
    const execute = deviceService.executeCommand as jest.Mock;
    const status = deviceService.getCommandStatus as jest.Mock;
    const detail = deviceService.getOwnerDeviceDetail as jest.Mock;
    execute.mockResolvedValue({ commandId: 72, requestId: 'cmd-72', status: 'SENT' });
    let finishStatus!: (value: { commandId: number; requestId: string; status: string; failureCode: string }) => void;
    status.mockReturnValue(new Promise((resolve) => { finishStatus = resolve; }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result, unmount } = await renderHook(() => useDeviceCommand({ deviceId: 9 }), { wrapper });

    let pending!: Promise<void>;
    await act(async () => {
      pending = result.current.executeCommand('TURN_ON');
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(status).toHaveBeenCalledWith(9, 'cmd-72', expect.any(AbortSignal));
    expect(detail).not.toHaveBeenCalled();
    await act(async () => {
      finishStatus({ commandId: 72, requestId: 'cmd-72', status: 'FAILED', failureCode: 'DEVICE_NO_ACK' });
      await pending;
    });
    expect(detail).not.toHaveBeenCalled();
    expect(result.current.noticeMessage).not.toBeNull();
    unmount();
    client.clear();
  });

  it('cancels its own in-flight recovery GET when the correlated terminal SSE arrives', async () => {
    const execute = deviceService.executeCommand as jest.Mock;
    const status = deviceService.getCommandStatus as jest.Mock;
    execute.mockResolvedValue({ commandId: 73, requestId: 'cmd-abort-73', status: 'SENT' });
    let signal!: AbortSignal;
    status.mockImplementation((_deviceId: number, _requestId: string, requestSignal: AbortSignal) => {
      signal = requestSignal;
      return new Promise(() => undefined);
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result, unmount } = await renderHook(() => useDeviceCommand({ deviceId: 9 }), { wrapper });
    let pending!: Promise<void>;
    await act(async () => {
      pending = result.current.executeCommand('TURN_ON');
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal.aborted).toBe(false);
    await act(async () => {
      realtimeClient._emitMockEvent('DEVICE_COMMAND_SUCCESS', {
        requestId: 'cmd-abort-73', deviceId: 9, status: 'SUCCESS',
      });
      await pending;
    });
    expect(signal.aborted).toBe(true);
    expect(result.current.isUpdating).toBe(false);
    unmount();
    client.clear();
  });
});
