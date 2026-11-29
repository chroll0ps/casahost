/**
 * Shared Owner Mobile command tracker.
 *
 * The app owns one authenticated SSE connection. This hook correlates its
 * terminal events by requestId and uses the command-status endpoint only as a
 * bounded fallback. Pre-terminal optimistic projections remain display-only;
 * a correlated backend terminal success may project its bounded accepted
 * operation into the cache before background DTO reconciliation.
 */

import { useState, useRef, useEffect, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { deviceService, type CommandStatusResponse } from '../services/device-service';
import { OwnerDeviceDto, parseDeviceState } from '../types/device';
import { patchAuthoritativeDeviceState, patchConfirmedCommandProjection } from '../state/device-cache';
import { deviceKeys } from '../state/device-keys';
import { normalizeDeviceCapabilities } from '../utils/device-capabilities';
import { useCommandFeedback } from '../components/feedback/CommandFeedbackContext';
import { realtimeClient } from '../realtime/realtime-client';
import { RealtimeEventName, RealtimeMessage } from '../realtime/types';
import { recordDeviceCommandActivity } from '../state/activity-cache';
import { scheduleCoalescedMobileBackgroundWork, scheduleMobileBackgroundWork } from '../performance/mobile-background';
import { startDevTrace, type DevTrace } from '../performance/dev-trace';

export interface UseDeviceCommandOptions {
  deviceId: number;
  propertyId?: number | null;
  roomId?: number | null;
  deviceName?: string;
  onStateReconciled?: (updatedDevice: OwnerDeviceDto) => void;
  onError?: (errorMessage: string) => void;
}

export interface OptimisticDeviceCommand {
  capabilityCode: string;
  parameters?: Record<string, unknown>;
  sequence: number;
  requestId?: string;
  phase: 'OPTIMISTIC' | 'PENDING' | 'CONFIRMED';
}

// Diagnostic view only: this records which capability families currently
// have requests in flight. It is never consulted to block a deliberate tap.
export const activeCapabilityLocks = new Set<string>();
const activeCommandSequencesByLock = new Map<string, Set<number>>();
// Global sequences survive hook/screen remounts so an older background state
// read cannot overwrite a newer command issued from another Owner surface.
let nextCommandIntentSequence = 0;
const latestCommandIntentByLock = new Map<string, number>();
const latestCommandIntentByDevice = new Map<number, number>();
const latestConfirmedCommandByDevice = new Map<number, number>();

export function getLockKey(deviceId: number, capabilityCode: string): string {
  const family = ['TURN_ON', 'TURN_OFF'].includes(capabilityCode)
    ? 'POWER'
    : ['OPEN', 'CLOSE', 'SET_POSITION'].includes(capabilityCode)
      ? 'CURTAIN_POSITION'
      : ['LOCK', 'UNLOCK'].includes(capabilityCode)
        ? 'LOCK_STATE'
        : capabilityCode;
  return `${deviceId}:${family}`;
}

function trackInFlightCommand(lockKey: string, sequence: number): void {
  const sequences = activeCommandSequencesByLock.get(lockKey) ?? new Set<number>();
  sequences.add(sequence);
  activeCommandSequencesByLock.set(lockKey, sequences);
  activeCapabilityLocks.add(lockKey);
}

function finishInFlightCommand(lockKey: string, sequence: number): void {
  const sequences = activeCommandSequencesByLock.get(lockKey);
  if (!sequences) return;
  sequences.delete(sequence);
  if (sequences.size === 0) {
    activeCommandSequencesByLock.delete(lockKey);
    activeCapabilityLocks.delete(lockKey);
  }
}

export function isAcceptedCommandStatus(status?: string | null): boolean {
  if (!status) return false;
  return ['ACCEPTED', 'PENDING', 'SENT', 'SUCCESS'].includes(status.toUpperCase());
}

function normalizedStatus(status?: string | null): string {
  return status?.toUpperCase() ?? '';
}

function isTerminalStatus(status?: string | null): boolean {
  return ['SUCCESS', 'FAILED', 'REJECTED', 'TIMEOUT'].includes(normalizedStatus(status));
}

const TERMINAL_EVENT_STATUS: Partial<Record<RealtimeEventName, string>> = {
  DEVICE_COMMAND_SUCCESS: 'SUCCESS',
  DEVICE_COMMAND_FAILED: 'FAILED',
  DEVICE_COMMAND_REJECTED: 'REJECTED',
  DEVICE_COMMAND_TIMEOUT: 'TIMEOUT',
};

function recordOf(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function commandStatusEvent(message: RealtimeMessage<unknown>, deviceId: number): CommandStatusResponse | null {
  const status = TERMINAL_EVENT_STATUS[message.event];
  const data = recordOf(message.data);
  const payload = recordOf(data?.payload) ?? data;
  if (!status || !payload || payload.deviceId !== deviceId || typeof payload.requestId !== 'string') return null;
  return {
    commandId: typeof payload.commandId === 'number' ? payload.commandId : 0,
    requestId: payload.requestId,
    status,
    failureCode: typeof payload.failureCode === 'string' ? payload.failureCode : null,
    completedAt: typeof payload.completedAt === 'string' ? payload.completedAt : null,
  };
}

/** Maps the command contract to concise Owner-facing copy. */
export function commandFailureMessage(status?: string | null, errorCode?: string | null): string {
  const statusValue = normalizedStatus(status);
  const code = errorCode?.toUpperCase() ?? '';
  if (code === 'MQTT_PUBLISH_FAILED') return 'Unable to send the command. Please try again when the connection is available.';
  if (code.includes('CONTROLLER_OFFLINE') || code.includes('CONTROLLER_NOT_READY') || code.includes('CONFIGURATION_OUT_OF_SYNC')) {
    return 'This controller is currently offline.';
  }
  if (code.includes('CAPABILITY') || code.includes('UNSUPPORTED')) return 'This action is not supported for this device.';
  if (statusValue === 'TIMEOUT' || code.includes('TIMEOUT') || code === 'TTL_EXPIRED') return 'Confirmation is taking longer than expected. Checking the latest device state.';
  if (statusValue === 'REJECTED') return 'The device rejected this action.';
  if (statusValue === 'FAILED') return 'The device could not complete that action. Please try again.';
  return 'The device could not accept that action. Please try again.';
}

function terminalEventSignature(result: CommandStatusResponse): CommandStatusResponse | null {
  return isTerminalStatus(result.status) ? result : null;
}

/** Expected-state predicate guards against inconsistent device projections. */
export function buildExpectedStatePredicate(
  capabilityCode: string,
  parameters?: Record<string, unknown>,
  currentStatePayload?: string | null
): (device: OwnerDeviceDto) => boolean {
  return (device: OwnerDeviceDto): boolean => {
    const updatedState = parseDeviceState(device.statePayload);
    const caps = normalizeDeviceCapabilities(device);
    switch (capabilityCode) {
      case 'TURN_ON': return updatedState.isOn === true || caps.isOn === true;
      case 'TURN_OFF': return updatedState.isOn === false || caps.isOn === false;
      case 'LOCK': return updatedState.isLocked === true || caps.isLocked === true;
      case 'UNLOCK': return updatedState.isLocked === false || caps.isLocked === false;
      case 'OPEN': return updatedState.isOpen === true || caps.currentPosition === 100 || caps.isOn === true || caps.stateSummary === 'Open';
      case 'CLOSE': return updatedState.isOpen === false || caps.currentPosition === 0 || caps.isOn === false || caps.stateSummary === 'Closed';
      case 'SET_TEMPERATURE': {
        const target = typeof parameters?.temperature === 'number' ? parameters.temperature : null;
        return target == null || (updatedState.targetTemperature != null && Math.abs(updatedState.targetTemperature - target) < 0.2)
          || (caps.targetTemperature != null && Math.abs(caps.targetTemperature - target) < 0.2);
      }
      case 'SET_MODE': {
        const mode = typeof parameters?.mode === 'string' ? parameters.mode.toUpperCase() : null;
        return !mode || updatedState.mode?.toUpperCase() === mode || caps.currentMode === mode;
      }
      case 'SET_FAN_SPEED': {
        const fan = typeof parameters?.fanSpeed === 'string' ? parameters.fanSpeed.toUpperCase() : null;
        return !fan || updatedState.fanSpeed?.toUpperCase() === fan || caps.currentFanSpeed === fan;
      }
      case 'SET_BRIGHTNESS': {
        const brightness = typeof parameters?.brightness === 'number' ? parameters.brightness : null;
        return brightness == null || (updatedState.brightness != null && Math.abs(updatedState.brightness - brightness) <= 1)
          || (caps.currentBrightness != null && Math.abs(caps.currentBrightness - brightness) <= 1);
      }
      case 'SET_POSITION': {
        const position = typeof parameters?.position === 'number' ? parameters.position : null;
        return position == null || (updatedState.position != null && Math.abs(updatedState.position - position) <= 1)
          || (caps.currentPosition != null && Math.abs(caps.currentPosition - position) <= 1);
      }
      default: return device.statePayload !== currentStatePayload;
    }
  };
}

const COMMAND_CONFIRMATION_WINDOW_MS = 18_000;

export function useDeviceCommand({
  deviceId,
  propertyId,
  roomId,
  deviceName,
  onStateReconciled,
  onError,
}: UseDeviceCommandOptions) {
  const queryClient = useQueryClient();
  const feedback = useCommandFeedback();
  const [isUpdating, setIsUpdating] = useState(false);
  const [updatingCapability, setUpdatingCapability] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [optimisticCommands, setOptimisticCommands] = useState<OptimisticDeviceCommand[]>([]);
  const optimisticCommandsRef = useRef<Map<number, OptimisticDeviceCommand>>(new Map());
  const isMountedRef = useRef(true);
  const awaitingTerminal = useRef<Map<number, string>>(new Map());
  const terminalEventsRef = useRef<Map<string, CommandStatusResponse>>(new Map());
  const terminalWaitersRef = useRef<Map<string, Set<(result: CommandStatusResponse) => void>>>(new Map());
  const commandTracesRef = useRef<Map<string, DevTrace>>(new Map());
  const backgroundCancellationsRef = useRef<Set<() => void>>(new Set());
  const detailReadControllersRef = useRef<Map<string, AbortController>>(new Map());
  const executeRef = useRef<(
    command: string,
    parameters: Record<string, unknown> | undefined,
    payload: string | null | undefined,
    sequence: number,
    trace: DevTrace,
  ) => Promise<void>>(async () => undefined);

  const visibleOptimistic = useCallback((commands: Map<number, OptimisticDeviceCommand>) => {
    return Array.from(commands.values())
      .filter((command) => latestCommandIntentByLock.get(getLockKey(deviceId, command.capabilityCode)) === command.sequence)
      .sort((a, b) => a.sequence - b.sequence);
  }, [deviceId]);

  const updateOptimistic = useCallback((sequence: number, next: OptimisticDeviceCommand | null) => {
    const updated = new Map(optimisticCommandsRef.current);
    if (next) updated.set(sequence, next);
    else updated.delete(sequence);
    optimisticCommandsRef.current = updated;
    if (isMountedRef.current) setOptimisticCommands(visibleOptimistic(updated));
  }, [visibleOptimistic]);

  const syncUpdatingState = useCallback(() => {
    if (!isMountedRef.current) return;
    const pending = Array.from(awaitingTerminal.current.entries());
    const latestPendingSequence = pending.reduce((latest, [sequence]) => Math.max(latest, sequence), 0);
    const latestPending = optimisticCommandsRef.current.get(latestPendingSequence);
    setIsUpdating(pending.length > 0);
    setUpdatingCapability(latestPending?.capabilityCode ?? null);
  }, []);

  const scheduleBackground = useCallback((work: () => void, coalesceKey?: string, onCancel?: () => void) => {
    let cancel = () => {};
    const run = () => {
      backgroundCancellationsRef.current.delete(cancel);
      work();
    };
    const cancelled = () => {
      backgroundCancellationsRef.current.delete(cancel);
      onCancel?.();
    };
    cancel = coalesceKey
      ? scheduleCoalescedMobileBackgroundWork(coalesceKey, run, 75, cancelled)
      : scheduleMobileBackgroundWork(run);
    backgroundCancellationsRef.current.add(cancel);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    const backgroundCancellations = backgroundCancellationsRef.current;
    const commandTraces = commandTracesRef.current;
    const detailReadControllers = detailReadControllersRef.current;
    const terminalEvents: RealtimeEventName[] = [
      'DEVICE_COMMAND_SUCCESS', 'DEVICE_COMMAND_FAILED', 'DEVICE_COMMAND_REJECTED', 'DEVICE_COMMAND_TIMEOUT',
    ];
    const subscriptions = terminalEvents.map((event) => realtimeClient.subscribe(event, (message) => {
      const result = commandStatusEvent(message as RealtimeMessage<unknown>, deviceId);
      if (!result) return;
      commandTracesRef.current.get(result.requestId)?.mark('C8-terminal-sse-received');
      terminalEventsRef.current.set(result.requestId, result);
      while (terminalEventsRef.current.size > 100) {
        const oldest = terminalEventsRef.current.keys().next().value;
        if (oldest) terminalEventsRef.current.delete(oldest);
        else break;
      }
      terminalWaitersRef.current.get(result.requestId)?.forEach((resolve) => resolve(result));
    }));
    return () => {
      isMountedRef.current = false;
      subscriptions.forEach((unsubscribe) => unsubscribe());
      backgroundCancellations.forEach((cancel) => cancel());
      backgroundCancellations.clear();
      commandTraces.clear();
      detailReadControllers.forEach((controller) => controller.abort());
      detailReadControllers.clear();
      // Backend requests remain in flight after a screen unmount. Their local
      // request trackers are intentionally not fabricated as terminal here.
    };
  }, [deviceId]);

  const waitForTerminalEvent = useCallback((requestId: string, timeoutMs: number) => {
    let cancel = () => {};
    const promise = new Promise<CommandStatusResponse | null>((resolve) => {
      const seen = terminalEventsRef.current.get(requestId);
      if (seen) { resolve(seen); return; }
      const waiters = terminalWaitersRef.current.get(requestId) ?? new Set<(result: CommandStatusResponse) => void>();
      let settled = false;
      const finish = (value: CommandStatusResponse | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        waiters.delete(onEvent);
        if (!waiters.size) terminalWaitersRef.current.delete(requestId);
        resolve(value);
      };
      const onEvent = (value: CommandStatusResponse) => finish(value);
      const timer = setTimeout(() => finish(null), timeoutMs);
      cancel = () => finish(null);
      waiters.add(onEvent);
      terminalWaitersRef.current.set(requestId, waiters);
      const raced = terminalEventsRef.current.get(requestId);
      if (raced) finish(raced);
    });
    return { promise, cancel };
  }, []);

  const waitForTerminalStatus = useCallback(async (requestId: string): Promise<CommandStatusResponse> => {
    const startedAt = Date.now();
    const pollInterval = realtimeClient.status === 'CONNECTED' ? 5_000 : 1_500;
    const terminalEventWait = waitForTerminalEvent(requestId, COMMAND_CONFIRMATION_WINDOW_MS);
    const terminalEvent = terminalEventWait.promise;
    let activeStatusController: AbortController | null = null;
    const finishWith = (result: CommandStatusResponse) => {
      terminalEventWait.cancel();
      activeStatusController?.abort();
      activeStatusController = null;
      terminalEventsRef.current.delete(requestId);
      return result;
    };
    // When SSE is healthy, let the correlated terminal push resolve the
    // command first. The durable status endpoint is a bounded recovery path,
    // not an eager POST -> GET hop on every accepted command.
    let nextStatusReadAt = startedAt + (realtimeClient.status === 'CONNECTED' ? pollInterval : 0);
    let statusRead: Promise<CommandStatusResponse | null> | null = null;

    while (Date.now() - startedAt < COMMAND_CONFIRMATION_WINDOW_MS) {
      const pushed = terminalEventSignature(terminalEventsRef.current.get(requestId) ?? { commandId: 0, requestId, status: '' });
      if (pushed) return finishWith(pushed);

      if (!statusRead && Date.now() >= nextStatusReadAt) {
        const controller = new AbortController();
        activeStatusController = controller;
        statusRead = Promise.resolve().then(() => deviceService.getCommandStatus(deviceId, requestId, controller.signal)).then((current) => {
          if (current.requestId !== requestId) throw new Error('COMMAND_STATUS_SCOPE_MISMATCH');
          const eventDuringRead = terminalEventsRef.current.get(requestId);
          return eventDuringRead ?? current;
        }).catch((error: unknown) => {
          if (activeStatusController === controller) activeStatusController = null;
          if (controller.signal.aborted) return null;
          if (error instanceof Error && error.message === 'COMMAND_STATUS_SCOPE_MISMATCH') throw error;
          // SSE remains the primary path through a transient status-read error.
          return null;
        });
      }

      type Outcome =
        | { kind: 'event'; result: CommandStatusResponse | null }
        | { kind: 'status'; result: CommandStatusResponse | null }
        | { kind: 'poll' };
      let pollTimer: ReturnType<typeof setTimeout> | null = null;
      const pollDue = statusRead
        ? new Promise<Outcome>(() => undefined)
        : new Promise<Outcome>((resolve) => {
          const delay = Math.max(0, nextStatusReadAt - Date.now());
          pollTimer = setTimeout(() => resolve({ kind: 'poll' }), delay);
        });

      let outcome: Outcome;
      try {
        const contenders: Promise<Outcome>[] = [
          terminalEvent.then((result) => ({ kind: 'event', result })),
          pollDue,
        ];
        if (statusRead) contenders.push(statusRead.then((result) => ({ kind: 'status', result })));
        outcome = await Promise.race(contenders);
      } catch (error) {
        terminalEventWait.cancel();
        throw error;
      } finally {
        if (pollTimer) clearTimeout(pollTimer);
      }

      if (outcome.kind === 'event') {
        if (outcome.result) return finishWith(outcome.result);
        break;
      }
      if (outcome.kind === 'poll') continue;
      if (outcome.result && isTerminalStatus(outcome.result.status)) return finishWith(outcome.result);
      activeStatusController = null;
      statusRead = null;
      nextStatusReadAt = Date.now() + pollInterval;
    }
    // One final durable read distinguishes a server TIMEOUT from a local
    // notification gap. Never fabricate a terminal status in the client.
    try {
      activeStatusController?.abort();
      activeStatusController = null;
      const controller = new AbortController();
      activeStatusController = controller;
      const lastRead = await deviceService.getCommandStatus(deviceId, requestId, controller.signal);
      if (lastRead.requestId !== requestId) throw new Error('COMMAND_STATUS_SCOPE_MISMATCH');
      const eventDuringRead = terminalEventsRef.current.get(requestId);
      if (eventDuringRead) return finishWith(eventDuringRead);
      return finishWith(isTerminalStatus(lastRead.status) ? lastRead : { ...lastRead, status: 'UNCONFIRMED' });
    } catch (error) {
      if (error instanceof Error && error.message === 'COMMAND_STATUS_SCOPE_MISMATCH') throw error;
      return finishWith({ commandId: 0, requestId, status: 'UNCONFIRMED' });
    } finally {
      terminalEventWait.cancel();
      activeStatusController?.abort();
      terminalEventsRef.current.delete(requestId);
    }
  }, [deviceId, waitForTerminalEvent]);

  const dispatchCommand = useCallback(async (
    capabilityCode: string,
    parameters: Record<string, unknown> | undefined,
    currentStatePayload: string | null | undefined,
    sequence: number,
    trace: DevTrace,
  ) => {
    const lockKey = getLockKey(deviceId, capabilityCode);
    const deviceKey = String(deviceId);
    let requestTracked = true;
    trackInFlightCommand(lockKey, sequence);
    awaitingTerminal.current.set(sequence, lockKey);
    syncUpdatingState();
    const finishRequest = () => {
      if (!requestTracked) return;
      requestTracked = false;
      awaitingTerminal.current.delete(sequence);
      finishInFlightCommand(lockKey, sequence);
      syncUpdatingState();
    };
    try {
      trace.mark('C3-mutation-started');
      const response = await deviceService.executeCommand(deviceId, capabilityCode, parameters, trace);
      trace.mark('C6-post-response');
      if (!isAcceptedCommandStatus(response.status) || !response.requestId) {
        throw Object.assign(new Error(commandFailureMessage(response.status, response.error)), {
          terminalStatus: normalizedStatus(response.status),
        });
      }
      commandTracesRef.current.set(response.requestId, trace);
      trace.mark('C7-request-id-registered');

      const accepted = optimisticCommandsRef.current.get(sequence);
      if (accepted) {
        updateOptimistic(sequence, { ...accepted, requestId: response.requestId, phase: 'PENDING' });
      }
      let terminal: CommandStatusResponse;
      if (normalizedStatus(response.status) === 'SUCCESS') {
        trace.mark('C8-terminal-post-response');
        terminal = response as CommandStatusResponse;
      } else {
        terminal = await waitForTerminalStatus(response.requestId);
      }
      commandTracesRef.current.delete(response.requestId);
      trace.mark('C9-command-waiter-resolved');
      if (!isTerminalStatus(terminal.status)) {
        throw Object.assign(new Error('DEVICE_STATUS_UNCONFIRMED'), { terminalStatus: 'UNCONFIRMED' });
      }

      if (terminal.status !== 'SUCCESS') {
        scheduleBackground(() => {
          recordDeviceCommandActivity(queryClient, deviceId, response.requestId, terminal.status, capabilityCode, parameters);
        });
        throw Object.assign(new Error(commandFailureMessage(terminal.status, terminal.failureCode)), {
          terminalStatus: terminal.status,
        });
      }

      const latestConfirmedSequence = latestConfirmedCommandByDevice.get(deviceId) ?? 0;
      const shouldApplyProjection = sequence >= latestConfirmedSequence;
      if (sequence > latestConfirmedSequence) {
        latestConfirmedCommandByDevice.set(deviceId, sequence);
      }
      finishRequest();

      // The correlated backend terminal SUCCESS is the user-visible command
      // completion boundary. Project the bounded accepted operation into the
      // cache and show feedback now; the detail GET below is enrichment only.
      const confirmedProjection = shouldApplyProjection
        ? patchConfirmedCommandProjection(
          queryClient,
          deviceId,
          capabilityCode,
          parameters,
          { propertyId, roomId },
        )
        : null;
      const latestOptimistic = optimisticCommandsRef.current.get(sequence);
      if (latestOptimistic) {
        if (confirmedProjection || sequence !== latestCommandIntentByLock.get(lockKey)) updateOptimistic(sequence, null);
        else updateOptimistic(sequence, { ...latestOptimistic, phase: 'CONFIRMED' });
      }
      if (isMountedRef.current && sequence === latestCommandIntentByLock.get(lockKey)) {
        feedback.notifyCommandSuccess(capabilityCode, deviceName || confirmedProjection?.displayName, parameters);
      }
      trace.mark('C10-notification-dispatched');
      scheduleBackground(() => {
        recordDeviceCommandActivity(queryClient, deviceId, response.requestId, terminal.status, capabilityCode, parameters);
      });

      // The read verifies the final device projection, but is deliberately
      // detached from command completion. A slow detail endpoint must not keep
      // the interaction promise or next user intent pending.
      trace.mark('C11-background-reconciliation-scheduled');
      scheduleBackground(() => { trace.mark('C11-background-reconciliation-started'); void (async () => {
        if (sequence < (latestConfirmedCommandByDevice.get(deviceId) ?? sequence)
          || sequence < (latestCommandIntentByDevice.get(deviceId) ?? sequence)) {
          trace.mark('C12-background-reconciliation-skipped-obsolete');
          trace.finish('success');
          return;
        }
        const controller = new AbortController();
        detailReadControllersRef.current.get(deviceKey)?.abort();
        detailReadControllersRef.current.set(deviceKey, controller);
        try {
          const updatedDevice = await deviceService.getOwnerDeviceDetail(deviceId, controller.signal);
          if (controller.signal.aborted) return;
          // A newer terminal success supersedes an older in-flight snapshot.
          if (sequence < (latestConfirmedCommandByDevice.get(deviceId) ?? sequence)) return;
          if (sequence < (latestCommandIntentByDevice.get(deviceId) ?? sequence)) return;

          const matches = buildExpectedStatePredicate(capabilityCode, parameters, currentStatePayload)(updatedDevice);
          if (matches) {
            patchAuthoritativeDeviceState(queryClient, updatedDevice);
            const isLatestIntent = sequence === latestCommandIntentByLock.get(lockKey);
            if (!isLatestIntent) return;
            updateOptimistic(sequence, null);
            onStateReconciled?.(updatedDevice);
            return;
          }

          // Detail reads may briefly lag a terminal controller ACK. Never let
          // that stale snapshot overwrite a newer SSE state or the terminal
          // command projection, and never turn an already-confirmed command
          // into a client-generated failure notification.
          const cached = queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(deviceId));
          const cachedMatches = cached
            && (!confirmedProjection || cached.statePayload !== confirmedProjection.statePayload)
            ? buildExpectedStatePredicate(capabilityCode, parameters, currentStatePayload)(cached)
            : false;
          if (cachedMatches || confirmedProjection) {
            const latestStatePayload = cachedMatches ? cached?.statePayload : confirmedProjection?.statePayload;
            const reconciled = {
              ...updatedDevice,
              ...(latestStatePayload !== undefined ? { statePayload: latestStatePayload } : {}),
              ...(cachedMatches && cached?.latestTelemetry !== undefined ? { latestTelemetry: cached.latestTelemetry } : {}),
            };
            patchAuthoritativeDeviceState(queryClient, reconciled);
            const isLatestIntent = sequence === latestCommandIntentByLock.get(lockKey);
            if (!isLatestIntent) return;
            updateOptimistic(sequence, null);
            if (cachedMatches) onStateReconciled?.(reconciled);
          }
        } catch {
          // Terminal SUCCESS already closed the command interaction. A
          // secondary detail-read failure is not a command failure.
        } finally {
          if (detailReadControllersRef.current.get(deviceKey) === controller) detailReadControllersRef.current.delete(deviceKey);
          trace.mark('C12-background-reconciliation-finished');
          trace.finish('success');
        }
      })(); }, `device-detail:${deviceId}`, () => {
        trace.mark('C12-background-reconciliation-coalesced');
        trace.finish('success');
      });
    } catch (error: unknown) {
      commandTracesRef.current.forEach((candidate, requestId) => {
        if (candidate === trace) commandTracesRef.current.delete(requestId);
      });
      finishRequest();
      trace.finish('failure');
      updateOptimistic(sequence, null);
      if (sequence !== latestCommandIntentByLock.get(lockKey)) return;

      const typedError = error as {
        response?: { status?: number };
        statusCode?: number;
        code?: string;
        details?: Record<string, unknown>;
        terminalStatus?: string;
      };
      const statusCode = typedError.statusCode ?? typedError.response?.status;
      const detailCode = typeof typedError.details?.error === 'string'
        ? typedError.details.error
        : typeof typedError.details?.code === 'string'
          ? typedError.details.code
          : typedError.code;

      const confirmationUncertain = typedError.terminalStatus === 'TIMEOUT'
        || typedError.terminalStatus === 'UNCONFIRMED'
        || statusCode === 408
        || detailCode?.toUpperCase().includes('TIMEOUT') === true
        || detailCode?.toUpperCase() === 'TTL_EXPIRED'
        || ['ECONNABORTED', 'ETIMEDOUT', 'ERR_TIMEOUT', 'NETWORK_ERROR'].includes(detailCode?.toUpperCase() ?? '')
        || (error instanceof Error && /timed? ?out|timeout/i.test(error.message));

      if (confirmationUncertain) {
        let refreshedDevice: OwnerDeviceDto | null = null;
        let stateSynchronized = false;
        const controller = new AbortController();
        detailReadControllersRef.current.get(deviceKey)?.abort();
        detailReadControllersRef.current.set(deviceKey, controller);
        try {
          refreshedDevice = await deviceService.getOwnerDeviceDetail(deviceId, controller.signal);
          if (controller.signal.aborted || sequence < (latestCommandIntentByDevice.get(deviceId) ?? sequence)) return;
          patchAuthoritativeDeviceState(queryClient, refreshedDevice);
          stateSynchronized = buildExpectedStatePredicate(capabilityCode, parameters, currentStatePayload)(refreshedDevice);
        } catch {
          // A failed state read does not turn an unknown command outcome into a device failure.
        } finally {
          if (detailReadControllersRef.current.get(deviceKey) === controller) detailReadControllersRef.current.delete(deviceKey);
        }
        if (sequence < (latestCommandIntentByLock.get(lockKey) ?? sequence)) return;
        const message = refreshedDevice
          ? 'Latest device state refreshed; command outcome remains unconfirmed.'
          : 'Confirmation is taking longer than expected. Check the latest device state before trying again.';
        if (isMountedRef.current) {
          setNoticeMessage(message);
          feedback.notifyCommandTimeout(capabilityCode, deviceName || refreshedDevice?.displayName, Boolean(refreshedDevice));
        }
        if (stateSynchronized && refreshedDevice) onStateReconciled?.(refreshedDevice);
        return;
      }

      const message = statusCode === 403
          ? 'You are not authorized to control this device.'
          : statusCode === 422
            ? commandFailureMessage(undefined, detailCode)
            : typedError.terminalStatus
              ? commandFailureMessage(typedError.terminalStatus, detailCode)
              : statusCode === 408 || detailCode?.toUpperCase().includes('TIMEOUT')
                ? commandFailureMessage('TIMEOUT')
                : error instanceof Error && error.message !== 'DEVICE_STATUS_UNCONFIRMED'
                  ? error.message
                  : 'Device is temporarily unavailable. Please try again.';
      if (isMountedRef.current) {
        setNoticeMessage(message);
        const failureTitle = detailCode?.toUpperCase() === 'MQTT_PUBLISH_FAILED'
          ? 'Unable to send the command'
          : typedError.terminalStatus === 'REJECTED'
            ? 'Device rejected the command'
            : 'Command failed';
        feedback.notifyCommandError(message, deviceName, failureTitle);
      }
      onError?.(message);
    }
  }, [deviceId, deviceName, feedback, onError, onStateReconciled, propertyId, queryClient, roomId, scheduleBackground, syncUpdatingState, updateOptimistic, waitForTerminalStatus]);

  useEffect(() => { executeRef.current = dispatchCommand; }, [dispatchCommand]);

  const executeCommand = useCallback((
    capabilityCode: string,
    parameters?: Record<string, unknown>,
    currentStatePayload?: string | null,
  ) => {
    const trace = startDevTrace(`device-command.${capabilityCode}`);
    trace.mark('C0-tap');
    trace.mark('C1-handler-entered');
    const lockKey = getLockKey(deviceId, capabilityCode);
    const sequence = ++nextCommandIntentSequence;
    const next: OptimisticDeviceCommand = { capabilityCode, parameters, sequence, phase: 'OPTIMISTIC' };
    latestCommandIntentByLock.set(lockKey, sequence);
    latestCommandIntentByDevice.set(deviceId, sequence);
    updateOptimistic(sequence, next);
    const deviceKey = String(deviceId);
    detailReadControllersRef.current.get(deviceKey)?.abort();
    detailReadControllersRef.current.delete(deviceKey);
    trace.mark('C2-optimistic-state-applied');
    if (isMountedRef.current) {
      setNoticeMessage(null);
      setIsUpdating(true);
      setUpdatingCapability(capabilityCode);
    }

    // Each deliberate commit gets its own requestId and waiter immediately;
    // older nonterminal commands never hold up a newer user intent.
    return executeRef.current(capabilityCode, parameters, currentStatePayload, sequence, trace);
  }, [deviceId, updateOptimistic]);

  const executeDebouncedTemperature = useCallback((temperature: number, currentStatePayload?: string | null) => {
    void executeCommand('SET_TEMPERATURE', { temperature }, currentStatePayload);
  }, [executeCommand]);

  return {
    executeCommand,
    executeDebouncedTemperature,
    isUpdating,
    updatingCapability,
    noticeMessage,
    optimisticCommands,
    optimisticCommand: optimisticCommands.at(-1) ?? null,
    dismissNotice: () => setNoticeMessage(null),
  };
}
