'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { services } from '@/lib/services';
import { DeviceCommand } from '@/types/permissions';
import { Device } from '@/types/domain';
import { notifyOwner } from '@/components/owner/OwnerNotifications';
import { deviceKeys } from '@/lib/realtime/realtime-cache-updaters';
import { useRealtimeClient, useRealtimeStatus } from '@/hooks/useRealtime';

export type CommandStatus = 'IDLE' | 'PENDING' | 'SENT' | 'SUCCESS' | 'FAILED' | 'TIMEOUT' | 'UNCONFIRMED' | 'REJECTED';
type TerminalCommandStatus = Extract<CommandStatus, 'SUCCESS' | 'FAILED' | 'TIMEOUT' | 'REJECTED' | 'UNCONFIRMED'>;
interface TerminalCommandResult {
  status: TerminalCommandStatus;
  failureCode?: string | null;
}

interface UseDeviceCommandOptions {
  deviceId: string;
  command: DeviceCommand;
  deviceName?: string;
  confirmationKey?: string | number | boolean | null;
  onSuccess?: () => void;
  onError?: (error: Error) => void;
}

export interface OptimisticDeviceCommand {
  command: DeviceCommand;
  payload: Record<string, unknown>;
}

interface CommandInput extends OptimisticDeviceCommand {
  sequence: number;
  deviceName?: string;
}

const TERMINAL = new Set<TerminalCommandStatus>(['SUCCESS', 'FAILED', 'TIMEOUT', 'REJECTED']);

function isTransportTimeout(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const value = error as { code?: unknown; message?: unknown; status?: unknown };
  const code = typeof value.code === 'string' ? value.code.toUpperCase() : '';
  const message = typeof value.message === 'string' ? value.message.toLowerCase() : '';
  return value.status === 408 || (value.status === 0 && !message.includes('api url is not configured'))
    || ['ECONNABORTED', 'ETIMEDOUT', 'ERR_TIMEOUT', 'NETWORK_ERROR'].includes(code)
    || /timed? ?out|timeout/.test(message);
}

function terminalStatus(value: unknown): TerminalCommandStatus | undefined {
  return typeof value === 'string' && TERMINAL.has(value as TerminalCommandStatus) ? value as TerminalCommandStatus : undefined;
}

function terminalResult(value: unknown): TerminalCommandResult | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const status = terminalStatus(record.status);
  if (!status) return undefined;
  return {
    status,
    failureCode: typeof record.failureCode === 'string' ? record.failureCode : null,
  };
}

function prettyValue(value: unknown) {
  if (typeof value !== 'string') return String(value ?? '').trim();
  return value.toLowerCase().replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase());
}

function successMessage(deviceName: string | undefined, command: DeviceCommand, payload: Record<string, unknown>) {
  const subject = deviceName?.trim() || 'Device';
  switch (command) {
    case 'TURN_ON': return `${subject} turned on`;
    case 'TURN_OFF': return `${subject} turned off`;
    case 'OPEN': return `${subject} opened`;
    case 'CLOSE': return `${subject} closed`;
    case 'LOCK': return `${subject} locked`;
    case 'UNLOCK': return `${subject} unlocked`;
    case 'SET_TEMPERATURE': return `Target temperature set to ${payload.temperature ?? 'the selected value'}°`;
    case 'SET_MODE': return `Mode set to ${prettyValue(payload.mode)}`;
    case 'SET_FAN_SPEED': return `Fan speed set to ${prettyValue(payload.fanSpeed)}`;
    case 'SET_BRIGHTNESS': return `Brightness set to ${payload.brightness ?? 'the selected value'}%`;
    case 'SET_POSITION': return `Position set to ${payload.position ?? 'the selected value'}%`;
    default: return `${subject} updated`;
  }
}

function confirmedProperties(command: DeviceCommand, payload: Record<string, unknown>): Record<string, unknown> {
  switch (command) {
    case 'TURN_ON': return { power: true, isOn: true };
    case 'TURN_OFF': return { power: false, isOn: false };
    case 'LOCK': return { locked: true, isLocked: true };
    case 'UNLOCK': return { locked: false, isLocked: false };
    case 'OPEN': return { isOpen: true, position: 100, currentPosition: 100 };
    case 'CLOSE': return { isOpen: false, position: 0, currentPosition: 0 };
    case 'SET_POSITION': return typeof payload.position === 'number' ? { position: payload.position, currentPosition: payload.position } : {};
    case 'SET_BRIGHTNESS': return typeof payload.brightness === 'number' ? { brightness: payload.brightness, brightnessLevel: payload.brightness } : {};
    case 'SET_TEMPERATURE': return typeof payload.temperature === 'number' ? { targetTemperature: payload.temperature, targetTemp: payload.temperature } : {};
    case 'SET_MODE': return typeof payload.mode === 'string' ? { mode: payload.mode } : {};
    case 'SET_FAN_SPEED': return typeof payload.fanSpeed === 'string' ? { fanSpeed: payload.fanSpeed, fan: payload.fanSpeed } : {};
    default: return {};
  }
}

function patchDeviceRecord(device: Device, id: string, patch: Record<string, unknown>): Device {
  return device.id === id ? { ...device, properties: { ...device.properties, ...patch } } : device;
}

function patchCachedDevice(queryClient: ReturnType<typeof useQueryClient>, deviceId: string,
                           command: DeviceCommand, payload: Record<string, unknown>) {
  const patch = confirmedProperties(command, payload);
  if (!Object.keys(patch).length) return;
  queryClient.setQueriesData<unknown>({ queryKey: deviceKeys.all }, (current: unknown) => {
    if (Array.isArray(current)) return current.map((item) =>
      item && typeof item === 'object' ? patchDeviceRecord(item as Device, deviceId, patch) : item);
    if (current && typeof current === 'object') return patchDeviceRecord(current as Device, deviceId, patch);
    return current;
  });
}

function matchesRequestedState(device: Device, command: DeviceCommand, payload: Record<string, unknown>) {
  const properties = device.properties ?? {};
  const near = (value: unknown, expected: unknown, tolerance = 1) =>
    typeof value === 'number' && typeof expected === 'number' && Math.abs(value - expected) <= tolerance;
  switch (command) {
    case 'TURN_ON': return properties.isOn === true || properties.power === true || properties.power === 'ON';
    case 'TURN_OFF': return properties.isOn === false || properties.power === false || properties.power === 'OFF';
    case 'LOCK': return properties.isLocked === true || properties.locked === true;
    case 'UNLOCK': return properties.isLocked === false || properties.locked === false;
    case 'OPEN': return properties.isOpen === true || near(properties.position, 100) || near(properties.currentPosition, 100);
    case 'CLOSE': return properties.isOpen === false || near(properties.position, 0) || near(properties.currentPosition, 0);
    case 'SET_POSITION': return near(properties.position, payload.position) || near(properties.currentPosition, payload.position);
    case 'SET_BRIGHTNESS': return near(properties.brightness, payload.brightness) || near(properties.brightnessLevel, payload.brightness);
    case 'SET_TEMPERATURE': return near(properties.targetTemperature, payload.temperature, 0.2) || near(properties.targetTemp, payload.temperature, 0.2);
    case 'SET_MODE': return typeof payload.mode === 'string' && properties.mode === payload.mode;
    case 'SET_FAN_SPEED': return typeof payload.fanSpeed === 'string' && (properties.fanSpeed === payload.fanSpeed || properties.fan === payload.fanSpeed);
    default: return false;
  }
}

function replaceCachedDevice(queryClient: ReturnType<typeof useQueryClient>, device: Device) {
  queryClient.setQueryData(deviceKeys.detail(device.id), device);
  queryClient.setQueriesData<unknown>({ queryKey: deviceKeys.all }, (current: unknown) => {
    if (Array.isArray(current)) return current.map((item) =>
      item && typeof item === 'object' && String((item as Device).id) === device.id ? device : item);
    return current && typeof current === 'object' && String((current as Device).id) === device.id ? device : current;
  });
}

export function useDeviceCommand({ deviceId, command, deviceName, confirmationKey, onSuccess, onError }: UseDeviceCommandOptions) {
  const [status, setStatus] = useState<CommandStatus>('IDLE');
  const [optimisticCommand, setOptimisticCommand] = useState<OptimisticDeviceCommand | null>(null);
  const activeInputRef = useRef<CommandInput | null>(null);
  const queuedInputRef = useRef<CommandInput | null>(null);
  const sequenceRef = useRef(0);
  const latestSequenceRef = useRef(0);
  const startInputRef = useRef<(input: CommandInput) => void>(() => undefined);
  const terminalEventsRef = useRef(new Map<string, TerminalCommandResult>());
  const terminalWaitersRef = useRef(new Map<string, Set<(value: TerminalCommandResult) => void>>());
  const realtimeClient = useRealtimeClient();
  const realtimeStatus = useRealtimeStatus();
  const realtimeStatusRef = useRef(realtimeStatus);
  useEffect(() => { realtimeStatusRef.current = realtimeStatus; }, [realtimeStatus]);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!realtimeClient) return;
    return realtimeClient.subscribe((event) => {
      if (event.type !== 'COMMAND_STATUS_CHANGED') return;
      const payload = event.payload && typeof event.payload === 'object'
        ? event.payload as Record<string, unknown> : {};
      const requestId = typeof payload.requestId === 'string' ? payload.requestId : undefined;
      const result = terminalResult(payload);
      if (!requestId || !result) return;
      terminalEventsRef.current.set(requestId, result);
      while (terminalEventsRef.current.size > 100) {
        const oldest = terminalEventsRef.current.keys().next().value;
        if (oldest) terminalEventsRef.current.delete(oldest); else break;
      }
      terminalWaitersRef.current.get(requestId)?.forEach((resolve) => resolve(result));
    });
  }, [realtimeClient]);

  const waitForEvent = useCallback((requestId: string, timeoutMs: number) => new Promise<TerminalCommandResult | undefined>((resolve) => {
    const seen = terminalEventsRef.current.get(requestId);
    if (seen) { resolve(seen); return; }
    const listeners = terminalWaitersRef.current.get(requestId) ?? new Set<(value: TerminalCommandResult) => void>();
    let settled = false;
    const finish = (value?: TerminalCommandResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      listeners.delete(onEvent);
      if (!listeners.size) terminalWaitersRef.current.delete(requestId);
      resolve(value);
    };
    const onEvent = (value: TerminalCommandResult) => finish(value);
    const timer = setTimeout(() => finish(), timeoutMs);
    listeners.add(onEvent);
    terminalWaitersRef.current.set(requestId, listeners);
    const raced = terminalEventsRef.current.get(requestId);
    if (raced) finish(raced);
  }), []);

  const waitForTerminal = useCallback(async (requestId: string): Promise<TerminalCommandResult> => {
    const startedAt = performance.now();
    while (performance.now() - startedAt < 22_000) {
      const eventStatus = terminalEventsRef.current.get(requestId);
      if (eventStatus) return eventStatus;
      try {
        const current = await services.deviceRepository.getCommandStatus(deviceId, requestId);
        if (current.requestId !== requestId) throw new Error('Command status did not match the request.');
        // An owner-scoped SSE terminal event can arrive while the fallback
        // GET is in flight. Prefer that committed event over a stale read.
        const eventDuringRead = terminalEventsRef.current.get(requestId);
        if (eventDuringRead) return eventDuringRead;
        const polledResult = terminalResult(current);
        if (polledResult) return polledResult;
      } catch (error) {
        if (error instanceof Error && error.message === 'Command status did not match the request.') throw error;
        // A transient status-read failure is not evidence that execution failed.
      }
      const interval = realtimeStatusRef.current === 'CONNECTED' ? 5_000 : 1_500;
      const delivered = await waitForEvent(requestId, Math.min(interval, Math.max(1, 22_000 - (performance.now() - startedAt))));
      if (delivered) return delivered;
    }
    try {
      const current = await services.deviceRepository.getCommandStatus(deviceId, requestId);
      if (current.requestId !== requestId) throw new Error('Command status did not match the request.');
      const eventDuringRead = terminalEventsRef.current.get(requestId);
      if (eventDuringRead) return eventDuringRead;
      return terminalResult(current) ?? { status: 'UNCONFIRMED' as const };
    } catch (error) {
      if (error instanceof Error && error.message === 'Command status did not match the request.') throw error;
      return { status: 'UNCONFIRMED' as const };
    }
  }, [deviceId, waitForEvent]);

  const mutation = useMutation({
    mutationFn: async (input: CommandInput) => {
      if (!services.deviceRepository.executeCommand) throw new Error('Owner command endpoint is unavailable.');
      const submitted = await services.deviceRepository.executeCommand(deviceId, input.command, input.payload);
      if (!submitted?.requestId) throw new Error('Command acknowledgement was incomplete.');
      if (submitted.status === 'PENDING' || submitted.status === 'SENT') setStatus('SENT');
      const result = submitted.status === 'SUCCESS'
        ? { status: 'SUCCESS' as const, failureCode: null }
        : await waitForTerminal(submitted.requestId);
      if (result.status !== 'SUCCESS') {
        throw Object.assign(new Error('Command did not reach confirmed success.'), {
          terminalStatus: result.status,
          failureCode: result.failureCode,
        });
      }
      return { requestId: submitted.requestId, input };
    },
    onSuccess: ({ input }) => {
      if (queuedInputRef.current) {
        const next = queuedInputRef.current;
        queuedInputRef.current = null;
        startInputRef.current(next);
        return;
      }
      activeInputRef.current = null;
      if (input.sequence !== latestSequenceRef.current) return;
      patchCachedDevice(queryClient, deviceId, input.command, input.payload);
      void queryClient.invalidateQueries({ queryKey: deviceKeys.detail(deviceId), refetchType: 'active' });
      setOptimisticCommand(null);
      setStatus('SUCCESS');
      notifyOwner({ tone: 'success', title: successMessage(input.deviceName, input.command, input.payload), message: 'The device confirmed the command.' });
      onSuccess?.();
    },
    onError: (error: unknown, input) => {
      if (queuedInputRef.current) {
        const next = queuedInputRef.current;
        queuedInputRef.current = null;
        startInputRef.current(next);
        return;
      }
      activeInputRef.current = null;
      if (input.sequence !== latestSequenceRef.current) return;
      setOptimisticCommand(null);
      const typedError = error as { terminalStatus?: CommandStatus; failureCode?: string | null; status?: number; message?: string };
      const uncertain = typedError.terminalStatus === 'TIMEOUT' || typedError.terminalStatus === 'UNCONFIRMED'
        || (!typedError.terminalStatus && isTransportTimeout(error));
      if (typedError.terminalStatus) setStatus(typedError.terminalStatus);
      else if (uncertain) setStatus('UNCONFIRMED');
      else if (typedError.status === 409) setStatus('REJECTED');
      else setStatus('FAILED');
      if (uncertain) {
        notifyOwner({ tone: 'warning', title: 'Confirmation delayed', message: 'Checking the latest device state before you try again.' });
        void services.deviceRepository.getDeviceById(deviceId).then((current) => {
          if (input.sequence !== latestSequenceRef.current) return;
          replaceCachedDevice(queryClient, current);
          if (matchesRequestedState(current, input.command, input.payload)) {
            notifyOwner({ tone: 'warning', title: 'Confirmation delayed', message: 'The latest device state reflects the requested value, but this command remains unconfirmed.' });
          } else {
            notifyOwner({ tone: 'warning', title: 'Confirmation delayed', message: 'The latest device state does not confirm this command; its outcome remains unknown.' });
          }
        }).catch(() => undefined);
      } else if (!(error instanceof Error && error.name === 'ApiError')) {
        const failureCode = typedError.failureCode?.toUpperCase();
        const rejected = typedError.terminalStatus === 'REJECTED' || typedError.status === 409;
        notifyOwner({
          tone: 'error',
          title: failureCode === 'MQTT_PUBLISH_FAILED'
            ? 'Unable to send the command'
            : rejected ? 'Device rejected the command' : `${input.deviceName?.trim() || 'Device'} could not complete the command`,
          message: failureCode === 'MQTT_PUBLISH_FAILED'
            ? 'Please try again when the connection is available.'
            : rejected ? 'The device declined this action.' : 'The device reported that it could not complete this action.',
        });
      }
      if (!uncertain) {
        void queryClient.invalidateQueries({ queryKey: deviceKeys.detail(deviceId), refetchType: 'active' });
      }
      if (!uncertain) {
        onError?.(error instanceof Error ? error : new Error('Command failed.'));
      }
      const failedSequence = input.sequence;
      setTimeout(() => {
        if (activeInputRef.current === null && latestSequenceRef.current === failedSequence) setStatus('IDLE');
      }, 3_000);
    },
  });

  const startInput = useCallback((input: CommandInput) => {
    activeInputRef.current = input;
    setStatus('PENDING');
    mutation.mutate(input);
  }, [mutation]);
  useEffect(() => { startInputRef.current = startInput; }, [startInput]);

  const execute = useCallback((payload: Record<string, unknown> = {}, commandOverride?: DeviceCommand) => {
    const requestedCommand = commandOverride ?? command;
    const normalizedPayload = { ...payload };
    const signature = JSON.stringify({ command: requestedCommand, payload: normalizedPayload });
    const active = activeInputRef.current;
    if (active && JSON.stringify({ command: active.command, payload: active.payload }) === signature) return;
    const queued = queuedInputRef.current;
    if (queued && JSON.stringify({ command: queued.command, payload: queued.payload }) === signature) return;
    const input: CommandInput = { command: requestedCommand, payload: normalizedPayload, deviceName, sequence: ++sequenceRef.current };
    latestSequenceRef.current = input.sequence;
    setOptimisticCommand({ command: requestedCommand, payload: normalizedPayload });
    setStatus('PENDING');
    if (active) {
      // Continuous controls keep at most one trailing command. Dragging stays
      // local; release replaces the queued value with the latest selection.
      queuedInputRef.current = input;
      return;
    }
    startInputRef.current(input);
  }, [command, deviceName]);

  useEffect(() => {
    if (activeInputRef.current === null && !queuedInputRef.current) setStatus('IDLE');
  }, [deviceId, confirmationKey]);

  return {
    status,
    execute,
    optimisticCommand,
    isLoading: status === 'PENDING' || status === 'SENT',
    isError: status === 'FAILED' || status === 'REJECTED',
    isWarning: status === 'TIMEOUT' || status === 'UNCONFIRMED',
    isSuccess: status === 'SUCCESS',
  };
}
