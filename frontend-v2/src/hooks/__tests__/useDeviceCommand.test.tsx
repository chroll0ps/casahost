import { renderHook, act } from '@testing-library/react';
import { useDeviceCommand } from '../useDeviceCommand';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MockScenario } from '@/mocks/MockScenario';
import { services } from '@/lib/services';
import React from 'react';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { DeviceCommand } from '@/types/permissions';
import type { Device } from '@/types/domain';
import { RealtimeContext } from '@/hooks/useRealtime';
import type { RealtimeClient } from '@/lib/realtime/RealtimeClient';

const queryClient = new QueryClient();
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

describe('useDeviceCommand', () => {
  beforeEach(() => {
    MockScenario.reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts in IDLE status', () => {
    const { result } = renderHook(() => useDeviceCommand({ deviceId: 'dev-1', command: 'TURN_ON' }), { wrapper });
    expect(result.current.status).toBe('IDLE');
  });

  it('transitions to SUCCESS on successful execution', async () => {
    const { result } = renderHook(() => useDeviceCommand({ deviceId: 'dev-1', command: 'TURN_ON' }), { wrapper });
    
    act(() => {
      result.current.execute();
    });
    
    await vi.waitFor(() => expect(result.current.status).toBe('PENDING'));
    
    // Wait for resolution
    await vi.waitFor(() => expect(result.current.status).toBe('SUCCESS'));
  });

  it('emits a concise owner notification for a successful device change', async () => {
    const notifications: CustomEvent[] = [];
    const listener = (event: Event) => notifications.push(event as CustomEvent);
    window.addEventListener('casahost-notification', listener);
    const { result } = renderHook(() => useDeviceCommand({ deviceId: 'dev-1', deviceName: 'Bedroom AC', command: 'TURN_OFF' }), { wrapper });
    act(() => result.current.execute());
    await vi.waitFor(() => expect(result.current.status).toBe('SUCCESS'));
    expect(notifications.at(-1)?.detail).toMatchObject({ tone: 'success', title: 'Bedroom AC turned off' });
    window.removeEventListener('casahost-notification', listener);
  });

  it('does not notify success merely because submission was accepted', async () => {
    vi.spyOn(services.deviceRepository, 'executeCommand').mockResolvedValue({ commandId: 31, requestId: 'cmd-31', status: 'SENT' });
    vi.spyOn(services.deviceRepository, 'getCommandStatus').mockImplementation(() => new Promise(() => {}));
    const notifications: CustomEvent[] = [];
    const listener = (event: Event) => notifications.push(event as CustomEvent);
    window.addEventListener('casahost-notification', listener);
    const { result } = renderHook(() => useDeviceCommand({ deviceId: 'dev-1', command: 'SET_POSITION' }), { wrapper });
    act(() => result.current.execute({ position: 40 }));
    await vi.waitFor(() => expect(result.current.status).toBe('SENT'));
    expect(notifications.some((item) => item.detail?.tone === 'success')).toBe(false);
    window.removeEventListener('casahost-notification', listener);
  });

  it('shows failure when the correlated command becomes FAILED', async () => {
    vi.spyOn(services.deviceRepository, 'executeCommand').mockResolvedValue({ commandId: 32, requestId: 'cmd-32', status: 'SENT' });
    vi.spyOn(services.deviceRepository, 'getCommandStatus').mockResolvedValue({ commandId: 32, requestId: 'cmd-32', status: 'FAILED' });
    const notifications: CustomEvent[] = [];
    const listener = (event: Event) => notifications.push(event as CustomEvent);
    window.addEventListener('casahost-notification', listener);
    const { result } = renderHook(() => useDeviceCommand({ deviceId: 'dev-1', command: 'SET_POSITION' }), { wrapper });
    act(() => result.current.execute({ position: 60 }));
    await vi.waitFor(() => expect(result.current.status).toBe('FAILED'));
    expect(notifications.some((item) => item.detail?.tone === 'success')).toBe(false);
    expect(notifications.at(-1)?.detail?.tone).toBe('error');
    window.removeEventListener('casahost-notification', listener);
  });

  it('treats a command timeout as uncertain and reconciles the latest canonical device state', async () => {
    vi.spyOn(services.deviceRepository, 'executeCommand').mockResolvedValue({ commandId: 33, requestId: 'cmd-33', status: 'SENT' });
    vi.spyOn(services.deviceRepository, 'getCommandStatus').mockResolvedValue({
      commandId: 33, requestId: 'cmd-33', status: 'TIMEOUT', failureCode: 'TTL_EXPIRED',
    });
    vi.spyOn(services.deviceRepository, 'getDeviceById').mockResolvedValue({
      id: 'dev-1', properties: { position: 40 },
    } as unknown as Device);
    const onError = vi.fn();
    const notifications: CustomEvent[] = [];
    const listener = (event: Event) => notifications.push(event as CustomEvent);
    window.addEventListener('casahost-notification', listener);
    const { result } = renderHook(() => useDeviceCommand({
      deviceId: 'dev-1', command: 'SET_POSITION', onError,
    }), { wrapper });

    act(() => result.current.execute({ position: 40 }));
    await vi.waitFor(() => expect(result.current.status).toBe('TIMEOUT'));
    await vi.waitFor(() => expect(notifications.some((item) => item.detail?.title === 'Confirmation delayed')).toBe(true));

    expect(result.current.isError).toBe(false);
    expect(result.current.isWarning).toBe(true);
    expect(notifications.some((item) => item.detail?.tone === 'error')).toBe(false);
    expect(notifications.some((item) => item.detail?.tone === 'success')).toBe(false);
    expect(onError).not.toHaveBeenCalled();
    window.removeEventListener('casahost-notification', listener);
  });

  it('keeps an HTTP submission timeout unconfirmed instead of reporting definite failure', async () => {
    vi.spyOn(services.deviceRepository, 'executeCommand').mockRejectedValue(Object.assign(new Error('Request timed out'), { status: 408 }));
    vi.spyOn(services.deviceRepository, 'getDeviceById').mockResolvedValue({ id: 'dev-1', properties: { power: 'ON' } } as unknown as Device);
    const onError = vi.fn();
    const notifications: CustomEvent[] = [];
    const listener = (event: Event) => notifications.push(event as CustomEvent);
    window.addEventListener('casahost-notification', listener);
    const { result } = renderHook(() => useDeviceCommand({ deviceId: 'dev-1', command: 'TURN_ON', onError }), { wrapper });

    act(() => result.current.execute());
    await vi.waitFor(() => expect(result.current.status).toBe('UNCONFIRMED'));
    expect(result.current.isError).toBe(false);
    expect(notifications.some((item) => item.detail?.tone === 'error')).toBe(false);
    expect(onError).not.toHaveBeenCalled();
    window.removeEventListener('casahost-notification', listener);
  });

  it('distinguishes a definite MQTT publish failure from an acknowledgement timeout', async () => {
    vi.spyOn(services.deviceRepository, 'executeCommand').mockResolvedValue({ commandId: 34, requestId: 'cmd-34', status: 'SENT' });
    vi.spyOn(services.deviceRepository, 'getCommandStatus').mockResolvedValue({
      commandId: 34, requestId: 'cmd-34', status: 'FAILED', failureCode: 'MQTT_PUBLISH_FAILED',
    });
    const notifications: CustomEvent[] = [];
    const listener = (event: Event) => notifications.push(event as CustomEvent);
    window.addEventListener('casahost-notification', listener);
    const { result } = renderHook(() => useDeviceCommand({ deviceId: 'dev-1', command: 'TURN_ON' }), { wrapper });

    act(() => result.current.execute());
    await vi.waitFor(() => expect(result.current.status).toBe('FAILED'));
    expect(notifications.at(-1)?.detail).toMatchObject({
      tone: 'error', title: 'Unable to send the command',
    });
    window.removeEventListener('casahost-notification', listener);
  });

  it('prefers committed terminal SSE success when it arrives during a stale timeout status read', async () => {
    const queryClient = new QueryClient();
    const listeners = new Set<(event: { type: string; payload?: unknown }) => void>();
    const realtimeClient = {
      connect: vi.fn(), disconnect: vi.fn(), getStatus: () => 'CONNECTED' as const,
      subscribe: (listener: (event: never) => void) => {
        listeners.add(listener as (event: { type: string; payload?: unknown }) => void);
        return () => listeners.delete(listener as (event: { type: string; payload?: unknown }) => void);
      },
      onStatusChange: () => () => undefined,
    } as unknown as RealtimeClient;
    let resolveStatus!: (value: { commandId: number; requestId: string; status: string }) => void;
    vi.spyOn(services.deviceRepository, 'executeCommand').mockResolvedValue({ commandId: 35, requestId: 'late-success-35', status: 'SENT' });
    vi.spyOn(services.deviceRepository, 'getCommandStatus').mockReturnValue(new Promise((resolve) => { resolveStatus = resolve; }));
    vi.spyOn(services.deviceRepository, 'getDeviceById').mockResolvedValue({ id: 'dev-1', properties: { power: 'ON' } } as unknown as Device);
    const testWrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <RealtimeContext.Provider value={{ client: realtimeClient, status: 'CONNECTED' }}>{children}</RealtimeContext.Provider>
      </QueryClientProvider>
    );
    const { result } = renderHook(() => useDeviceCommand({ deviceId: 'dev-1', command: 'TURN_ON' }), { wrapper: testWrapper });

    act(() => result.current.execute());
    await vi.waitFor(() => expect(services.deviceRepository.getCommandStatus).toHaveBeenCalledWith('dev-1', 'late-success-35'));
    act(() => listeners.forEach((listener) => listener({ type: 'COMMAND_STATUS_CHANGED', payload: { requestId: 'late-success-35', status: 'SUCCESS' } })));
    await act(async () => resolveStatus({ commandId: 35, requestId: 'late-success-35', status: 'TIMEOUT' }));

    await vi.waitFor(() => expect(result.current.status).toBe('SUCCESS'));
    expect(result.current.isWarning).toBe(false);
  });

  it('emits a concise owner notification for a local command failure', async () => {
    const notifications: CustomEvent[] = [];
    const listener = (event: Event) => notifications.push(event as CustomEvent);
    window.addEventListener('casahost-notification', listener);
    MockScenario.set({ commandOutcome: '500' });
    const { result } = renderHook(() => useDeviceCommand({ deviceId: 'dev-1', deviceName: 'Bedroom AC', command: 'TURN_ON' }), { wrapper });
    act(() => result.current.execute());
    await vi.waitFor(() => expect(result.current.status).toBe('FAILED'));
    expect(notifications.at(-1)?.detail).toMatchObject({ tone: 'error', title: 'Bedroom AC could not complete the command' });
    window.removeEventListener('casahost-notification', listener);
  });

  it('transitions to FAILED on server error', async () => {
    MockScenario.set({ responseStatus: '500', commandOutcome: '500' });
    const { result } = renderHook(() => useDeviceCommand({ deviceId: 'dev-1', command: 'TURN_ON' }), { wrapper });
    
    act(() => {
      result.current.execute();
    });
    
    await vi.waitFor(() => expect(result.current.status).toBe('FAILED'));
  });

  it('transitions to REJECTED on 409 conflict', async () => {
    MockScenario.set({ commandOutcome: '409' });
    const { result } = renderHook(() => useDeviceCommand({ deviceId: 'dev-1', command: 'TURN_ON' }), { wrapper });
    
    act(() => {
      result.current.execute();
    });
    
    await vi.waitFor(() => expect(result.current.status).toBe('REJECTED'));
  });

  it('transitions to TIMEOUT on timeout', async () => {
    MockScenario.set({ commandOutcome: 'TIMEOUT' });
    const { result } = renderHook(() => useDeviceCommand({ deviceId: 'dev-1', command: 'TURN_ON' }), { wrapper });
    
    act(() => {
      result.current.execute();
    });
    
    await vi.waitFor(() => expect(result.current.status).toBe('UNCONFIRMED'));
    expect(result.current.isWarning).toBe(true);
    expect(result.current.isError).toBe(false);
  });

  it('keeps a SENT command pending when the requested button command changes', async () => {
    const executeCommand = vi.spyOn(services.deviceRepository, 'executeCommand').mockResolvedValue({
      commandId: 1,
      requestId: 'test-request',
      status: 'SENT',
    });
    vi.spyOn(services.deviceRepository, 'getCommandStatus').mockImplementation(() => new Promise(() => {}));
    const { result, rerender } = renderHook(({ command }: { command: DeviceCommand }) => useDeviceCommand({ deviceId: 'dev-1', command }), {
      initialProps: { command: 'TURN_ON' as DeviceCommand },
      wrapper,
    });

    act(() => result.current.execute());
    await vi.waitFor(() => expect(result.current.status).toBe('SENT'));

    rerender({ command: 'TURN_OFF' });
    expect(result.current.status).toBe('SENT');
    expect(result.current.isLoading).toBe(true);
    act(() => result.current.execute());
    expect(executeCommand).toHaveBeenCalledTimes(1);
  });

  it('keeps a SENT command pending when a state event changes the confirmation key', async () => {
    vi.spyOn(services.deviceRepository, 'executeCommand').mockResolvedValue({
      commandId: 2,
      requestId: 'state-change-request',
      status: 'SENT',
    });
    vi.spyOn(services.deviceRepository, 'getCommandStatus').mockImplementation(() => new Promise(() => {}));
    const { result, rerender } = renderHook(({ confirmationKey }: { confirmationKey: boolean }) => useDeviceCommand({ deviceId: 'dev-1', command: 'TURN_ON', confirmationKey }), {
      initialProps: { confirmationKey: false },
      wrapper,
    });

    act(() => result.current.execute());
    await vi.waitFor(() => expect(result.current.status).toBe('SENT'));

    rerender({ confirmationKey: true });
    expect(result.current.status).toBe('SENT');
    expect(result.current.isLoading).toBe(true);
  });

  it('labels a late terminal success with the action originally submitted', async () => {
    vi.spyOn(services.deviceRepository, 'executeCommand').mockResolvedValue({
      commandId: 3, requestId: 'original-action', status: 'SENT',
    });
    let finishStatus!: (value: { commandId: number; requestId: string; status: string }) => void;
    vi.spyOn(services.deviceRepository, 'getCommandStatus').mockReturnValue(
      new Promise((resolve) => { finishStatus = resolve; }),
    );
    const notifications: CustomEvent[] = [];
    const listener = (event: Event) => notifications.push(event as CustomEvent);
    window.addEventListener('casahost-notification', listener);
    const { result, rerender } = renderHook(({ command }: { command: DeviceCommand }) =>
      useDeviceCommand({ deviceId: 'dev-1', deviceName: 'Bedroom Light', command }), {
      initialProps: { command: 'TURN_ON' as DeviceCommand }, wrapper,
    });
    act(() => result.current.execute());
    await vi.waitFor(() => expect(result.current.status).toBe('SENT'));
    rerender({ command: 'TURN_OFF' });
    await act(async () => finishStatus({ commandId: 3, requestId: 'original-action', status: 'SUCCESS' }));
    await vi.waitFor(() => expect(result.current.status).toBe('SUCCESS'));
    expect(notifications.at(-1)?.detail?.title).toBe('Bedroom Light turned on');
    window.removeEventListener('casahost-notification', listener);
  });
});
