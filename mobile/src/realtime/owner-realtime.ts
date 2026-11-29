
import { useSyncExternalStore } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { QueryClient } from '@tanstack/react-query';
import { authService } from '../auth/auth-service';
import { defaultTokenProvider } from '../api/auth-token-provider';
import { secureStorage } from '../storage/secure-storage';
import { connectivityService } from '../network/connectivity';
import { OwnerDeviceDto, parseDevicePayloadRecord } from '../types/device';
import {
  forgetDeviceCacheQuery,
  getIndexedAuthorizedDevice,
  indexExistingDeviceCaches,
  patchAuthoritativeDeviceDelta,
} from '../state/device-cache';
import { deviceKeys } from '../state/device-keys';
import { ENV } from '../config/env';
import { realtimeClient } from './realtime-client';
import { RealtimeMessage, RealtimeStatus } from './types';
import { recordDeviceCommandActivity } from '../state/activity-cache';
import { scheduleMobileBackgroundWork, scheduleCoalescedMobileBackgroundWork } from '../performance/mobile-background';
import { sceneKeys } from '../state/scene-keys';
import { automationKeys } from '../state/automation-keys';
import { scheduleKeys } from '../state/schedule-keys';
import { activityKeys } from '../state/activity-keys';
import { clearSceneExecutionFlight } from '../hooks/useScenes';
import {
  PageResponse,
  SceneExecutionActionDto,
  SceneExecutionChangedEvent,
  SceneExecutionDto,
  SceneExecutionSummaryDto,
  SceneExecutionStatus,
} from '../types/scene';
import { AutomationDetailDto, AutomationSummaryDto } from '../types/automation';
import { ScheduleDetailDto, ScheduleSummaryDto } from '../types/schedule';
import { recommendationKeys } from '../state/recommendation-keys';

type RealtimeRecord = Record<string, unknown>;
type DeviceUpdateListener = (device: OwnerDeviceDto) => void;

const MAX_REALTIME_SIDE_EFFECT_KEYS = 500;
const terminalSceneStatuses = new Set<SceneExecutionStatus>(['SUCCESS', 'FAILED', 'PARTIAL_FAILURE']);
const terminalCommandStatuses = new Set(['SUCCESS', 'FAILED', 'REJECTED', 'TIMEOUT']);

function rememberBounded(set: Set<string>, key: string): boolean {
  if (set.has(key)) return false;
  if (set.size >= MAX_REALTIME_SIDE_EFFECT_KEYS) {
    const oldest = set.values().next().value;
    if (oldest) set.delete(oldest);
  }
  set.add(key);
  return true;
}

function sceneStatus(value: unknown): value is SceneExecutionStatus {
  return value === 'PENDING' || value === 'RUNNING' || value === 'SUCCESS'
    || value === 'FAILED' || value === 'PARTIAL_FAILURE';
}

const sceneStatusRank: Record<SceneExecutionStatus, number> = {
  PENDING: 0,
  RUNNING: 1,
  SUCCESS: 2,
  FAILED: 2,
  PARTIAL_FAILURE: 2,
};

function canApplySceneStatus(
  current: SceneExecutionStatus,
  incoming: SceneExecutionStatus,
  currentCompletedAt?: string | null,
  incomingCompletedAt?: unknown,
): boolean {
  if (sceneStatusRank[incoming] < sceneStatusRank[current]) return false;
  if (sceneStatusRank[current] < 2 || sceneStatusRank[incoming] < 2 || current === incoming) return true;
  if (typeof incomingCompletedAt !== 'string' || !currentCompletedAt) return false;
  return Date.parse(incomingCompletedAt) > Date.parse(currentCompletedAt);
}

function mergeSceneSummary(
  old: SceneExecutionSummaryDto,
  data: RealtimeRecord,
  status: SceneExecutionStatus,
): SceneExecutionSummaryDto {
  return {
    ...old,
    ...(typeof data.sceneName === 'string' ? { sceneName: data.sceneName } : {}),
    status,
    ...(typeof data.totalActions === 'number' ? { totalActions: data.totalActions } : {}),
    ...(typeof data.completedActions === 'number' ? { completedActions: data.completedActions } : {}),
    ...(typeof data.failedActions === 'number' ? { failedActions: data.failedActions } : {}),
    ...(typeof data.startedAt === 'string' || data.startedAt === null ? { startedAt: data.startedAt } : {}),
    ...(typeof data.completedAt === 'string' || data.completedAt === null ? { completedAt: data.completedAt } : {}),
    ...(typeof data.failureCode === 'string' || data.failureCode === null ? { failureCode: data.failureCode } : {}),
  };
}

function mergeSceneAction(
  old: SceneExecutionActionDto,
  current: RealtimeRecord,
): SceneExecutionActionDto {
  const actionStatus = current.status === 'PENDING' || current.status === 'RUNNING'
    || current.status === 'SUCCESS' || current.status === 'FAILED'
    || current.status === 'REJECTED' || current.status === 'TIMEOUT' || current.status === 'SKIPPED'
    ? current.status
    : old.status;
  const terminal = new Set(['SUCCESS', 'FAILED', 'REJECTED', 'TIMEOUT', 'SKIPPED']);
  return {
    ...old,
    ...(positiveId(current.deviceId) ? { deviceId: positiveId(current.deviceId)! } : {}),
    ...(typeof current.deviceName === 'string' ? { deviceName: current.deviceName, deviceDisplayName: current.deviceName } : {}),
    ...(typeof current.capabilityCode === 'string' ? { capabilityCode: current.capabilityCode } : {}),
    ...(typeof current.executionOrder === 'number' ? { executionOrder: current.executionOrder } : {}),
    ...(typeof current.requestId === 'string' ? { requestId: current.requestId } : {}),
    ...(terminal.has(old.status) && old.status !== actionStatus ? {} : { status: actionStatus }),
  };
}

function isRecord(value: unknown): value is RealtimeRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function positiveId(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function eventDeviceId(data: unknown): number | null {
  if (!isRecord(data)) return null;
  return positiveId(data.deviceId) ?? positiveId((data.payload as RealtimeRecord | undefined)?.deviceId);
}

function serializedPayload(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value;
  if (isRecord(value)) {
    try {
      return JSON.stringify(value);
    } catch {
      return null;
    }
  }
  return null;
}

/** Uses the same state/telemetry envelope parser as REST device rendering. */
export function normalizeRealtimePayload(data: unknown, envelope: 'state' | 'telemetry'): RealtimeRecord {
  if (!isRecord(data)) return {};
  const raw = data[envelope];
  if (typeof raw === 'string') return parseDevicePayloadRecord(raw, envelope);
  if (isRecord(raw)) return raw;
  return {};
}

class OwnerRealtimeCoordinator {
  private queryClient: QueryClient | null = null;
  private started = false;
  private appStateSubscription: { remove: () => void } | null = null;
  private connectivityUnsubscribe: (() => void) | null = null;
  private deviceListeners = new Set<DeviceUpdateListener>();
  private statusListeners = new Set<(status: RealtimeStatus) => void>();
  private status: RealtimeStatus = realtimeClient.status;
  private connectedOnce = false;
  private readonly deviceStateRevisions = new Map<number, number>();
  private readonly telemetryIngestedAt = new Map<number, number>();
  private deviceQueryCacheUnsubscribe: (() => void) | null = null;
  private readonly processedActivityTransitions = new Set<string>();
  private readonly processedSceneMembershipRecoveries = new Set<string>();
  private streamEventUnsubscribe: (() => void) | null = null;
  private streamStatusUnsubscribe: (() => void) | null = null;

  constructor() {
    realtimeClient.setAuthFailureHandler((statusCode) => this.refreshAfterAuthFailure(statusCode));
    this.streamEventUnsubscribe = realtimeClient.subscribe('DEVICE_STATE_CHANGED', (message) => {
      this.handleDeviceEvent(message);
    });
    const telemetryUnsubscribe = realtimeClient.subscribe('TELEMETRY_UPDATED', (message) => {
      this.handleDeviceEvent(message);
    });
    const commandEvents = [
      'DEVICE_COMMAND_PENDING',
      'DEVICE_COMMAND_SENT',
      'DEVICE_COMMAND_SUCCESS',
      'DEVICE_COMMAND_FAILED',
      'DEVICE_COMMAND_REJECTED',
      'DEVICE_COMMAND_TIMEOUT',
    ] as const;
    const commandUnsubscribes = commandEvents.map((event) =>
      realtimeClient.subscribe(event, (message) => {
        const queryClient = this.queryClient;
        if (!queryClient || !ENV.realtimeEnabled || !isRecord(message.data)) return;
        const data = message.data;
        const payload = isRecord(data.payload) ? data.payload : data;
        const deviceId = eventDeviceId(data);
        const knownDevice = deviceId ? this.getKnownAuthorizedDevice(deviceId) : undefined;
        const propertyId = positiveId(data.propertyId) ?? knownDevice?.propertyId;
        const requestId = typeof payload.requestId === 'string' ? payload.requestId : undefined;
        const status = String(payload.status ?? event.replace('DEVICE_COMMAND_', ''));
        const shouldRefreshActivity = Boolean(propertyId && requestId && terminalCommandStatuses.has(status)
          && rememberBounded(this.processedActivityTransitions, `command:${requestId}:${status}`));

        // Keep each request's session-history row, but coalesce the replaceable
        // server Activity invalidation independently per property.
        if (shouldRefreshActivity && propertyId) {
          scheduleCoalescedMobileBackgroundWork(`activity-property:${propertyId}`, () => {
            if (this.queryClient !== queryClient || !ENV.realtimeEnabled) return;
            void queryClient.invalidateQueries({
              queryKey: activityKeys.property(propertyId),
              refetchType: 'active',
            });
          });
        }
        // The command hook's requestId waiter must receive the same SSE frame
        // before Activity/cache fan-out starts. Keep this listener constant-
        // time and move all noncritical command-history work to a later task.
        scheduleMobileBackgroundWork(() => {
          if (this.queryClient !== queryClient || !ENV.realtimeEnabled) return;
          if (deviceId && requestId) {
            recordDeviceCommandActivity(queryClient, deviceId, requestId,
              event.replace('DEVICE_COMMAND_', ''), undefined, undefined, message.timestamp);
          }
        });
        // Terminal command events update command trackers, not device state.
        // The correlated hook receives this frame synchronously; Activity
        // history and its server refresh are intentionally background work.
      })
    );
    const sceneExecutionUnsubscribe = realtimeClient.subscribe('SCENE_EXECUTION_CHANGED', (message) => {
      this.handleSceneExecutionEvent(message);
    });
    const ruleChangedUnsubscribe = realtimeClient.subscribe('RULE_CHANGED', (message) => {
      this.handleRuleChangedEvent(message);
    });
    const ruleExecutionChangedUnsubscribe = realtimeClient.subscribe('RULE_EXECUTION_CHANGED', (message) => {
      this.handleRuleExecutionChangedEvent(message);
    });
    const scheduleChangedUnsubscribe = realtimeClient.subscribe('SCHEDULE_CHANGED', (message) => {
      this.handleScheduleChangedEvent(message);
    });
    const scheduleRunChangedUnsubscribe = realtimeClient.subscribe('SCHEDULE_RUN_CHANGED', (message) => {
      this.handleScheduleRunChangedEvent(message);
    });
    const recommendationCreatedUnsubscribe = realtimeClient.subscribe('RECOMMENDATION_CREATED', (message) => {
      this.handleRecommendationEvent(message);
    });
    const recommendationUpdatedUnsubscribe = realtimeClient.subscribe('RECOMMENDATION_UPDATED', (message) => {
      this.handleRecommendationEvent(message);
    });
    const originalEventUnsubscribe = this.streamEventUnsubscribe;
    this.streamEventUnsubscribe = () => {
      originalEventUnsubscribe?.();
      telemetryUnsubscribe();
      commandUnsubscribes.forEach((unsubscribe) => unsubscribe());
      sceneExecutionUnsubscribe();
      ruleChangedUnsubscribe();
      ruleExecutionChangedUnsubscribe();
      scheduleChangedUnsubscribe();
      scheduleRunChangedUnsubscribe();
      recommendationCreatedUnsubscribe();
      recommendationUpdatedUnsubscribe();
    };
    this.streamStatusUnsubscribe = realtimeClient.onStatusChange((status) => {
      this.status = status;
      this.statusListeners.forEach((listener) => listener(status));
      if (status === 'CONNECTED') {
        const wasReconnect = this.connectedOnce;
        this.connectedOnce = true;
        if (wasReconnect) void this.refetchActiveDeviceQueries();
      }
    });
  }

  getStatus(): RealtimeStatus {
    return this.status;
  }

  subscribeStatus(listener: (status: RealtimeStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => this.statusListeners.delete(listener);
  }

  subscribeDeviceUpdates(listener: DeviceUpdateListener): () => void {
    this.deviceListeners.add(listener);
    return () => this.deviceListeners.delete(listener);
  }

  attachQueryClient(client: QueryClient): void {
    if (this.queryClient === client) return;
    this.deviceQueryCacheUnsubscribe?.();
    this.queryClient = client;
    indexExistingDeviceCaches(client);
    this.deviceQueryCacheUnsubscribe = client.getQueryCache().subscribe((event) => {
      if (event.type === 'removed') forgetDeviceCacheQuery(client, event.query.queryKey);
    });
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.appStateSubscription = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') {
        void this.connectAndSync();
      } else {
        realtimeClient.disconnect();
      }
    });
    this.connectivityUnsubscribe = connectivityService.subscribe((online) => {
      if (!online) {
        realtimeClient.disconnect();
      } else if (AppState.currentState === 'active') {
        void this.connectAndSync();
      }
    });
    if (AppState.currentState === 'active') await this.connectAndSync();
  }

  stop(): void {
    this.started = false;
    this.appStateSubscription?.remove();
    this.appStateSubscription = null;
    this.connectivityUnsubscribe?.();
    this.connectivityUnsubscribe = null;
    realtimeClient.disconnect();
  }

  async connectAndSync(): Promise<void> {
    if (!this.started || AppState.currentState !== 'active') return;
    await realtimeClient.connect();
    // The CONNECTED transition handler performs one active-query recovery on
    // reconnect. Do not repeat it here after the same connection succeeds.
  }

  private handleDeviceEvent(message: RealtimeMessage<unknown>): void {
    if (!this.queryClient || !ENV.realtimeEnabled) return;
    const deviceId = eventDeviceId(message.data);
    if (!deviceId || !this.isKnownAuthorizedDevice(deviceId)) return;

    const eventData = isRecord(message.data) ? message.data : {};
    const stateRevision = message.event === 'DEVICE_STATE_CHANGED'
      ? positiveId(eventData.stateRevision)
      : null;
    const lastStateRevision = this.deviceStateRevisions.get(deviceId);
    if (stateRevision !== null && lastStateRevision !== undefined && stateRevision <= lastStateRevision) return;
    const telemetryIngestedAt = message.event === 'TELEMETRY_UPDATED'
      ? Date.parse(String(eventData.ingestedAt ?? ''))
      : Number.NaN;
    const lastTelemetryIngestedAt = this.telemetryIngestedAt.get(deviceId);
    if (Number.isFinite(telemetryIngestedAt)
      && lastTelemetryIngestedAt !== undefined
      && telemetryIngestedAt <= lastTelemetryIngestedAt) return;

    const eventPayload = message.event === 'DEVICE_STATE_CHANGED'
      ? serializedPayload(eventData.state)
      : serializedPayload(eventData.telemetry);
    if (eventPayload == null) {
      // State deltas are normally complete. If a future compatible server
      // event omits one, recover only an actively observed device detail.
      if (message.event === 'DEVICE_STATE_CHANGED') {
        void this.queryClient.invalidateQueries({
          queryKey: deviceKeys.detail(deviceId),
          exact: true,
          refetchType: 'active',
        });
      }
      return;
    }
    const delta = eventPayload == null
      ? {}
      : message.event === 'DEVICE_STATE_CHANGED'
        ? { statePayload: eventPayload }
        : { latestTelemetry: eventPayload };
    const immediate = patchAuthoritativeDeviceDelta(this.queryClient, deviceId, delta);
    if (immediate && message.event === 'DEVICE_STATE_CHANGED') {
      if (stateRevision !== null) {
        this.deviceStateRevisions.set(deviceId, stateRevision);
        if (this.deviceStateRevisions.size > MAX_REALTIME_SIDE_EFFECT_KEYS) {
          const oldest = this.deviceStateRevisions.keys().next().value;
          if (oldest !== undefined) this.deviceStateRevisions.delete(oldest);
        }
      }
    } else if (immediate && message.event === 'TELEMETRY_UPDATED' && Number.isFinite(telemetryIngestedAt)) {
      this.telemetryIngestedAt.set(deviceId, telemetryIngestedAt);
      if (this.telemetryIngestedAt.size > MAX_REALTIME_SIDE_EFFECT_KEYS) {
        const oldest = this.telemetryIngestedAt.keys().next().value;
        if (oldest !== undefined) this.telemetryIngestedAt.delete(oldest);
      }
    }
    if (immediate) this.deviceListeners.forEach((listener) => listener(immediate));
    if (immediate && message.event === 'DEVICE_STATE_CHANGED' && eventData.stateChanged !== false) {
      const propertyId = immediate.propertyId;
      scheduleCoalescedMobileBackgroundWork(`activity-property:${propertyId}`, () => {
        void this.queryClient?.invalidateQueries({
          queryKey: activityKeys.property(propertyId),
          refetchType: 'active',
        });
      });
    }
  }

  private handleSceneExecutionEvent(message: RealtimeMessage<unknown>): void {
    if (!this.queryClient || !ENV.realtimeEnabled || !isRecord(message.data)) return;
    const data = message.data as Partial<SceneExecutionChangedEvent>;
    const propertyId = positiveId(data.propertyId);
    const sceneId = positiveId(data.sceneId);
    const executionId = positiveId(data.executionId);
    const status = sceneStatus(data.status) ? data.status : undefined;
    if (!propertyId || !sceneId || !executionId || !status) return;

    const existing = this.queryClient.getQueryData<SceneExecutionDto>(
      sceneKeys.execution(propertyId, executionId)
    );
    const applyExecutionState = !existing
      || canApplySceneStatus(existing.status, status, existing.completedAt, data.completedAt);
    if (applyExecutionState) {
      if (existing) {
        const currentAction = isRecord(data.currentAction) ? data.currentAction : undefined;
        const actions = currentAction?.executionActionId == null
          ? existing.actions
          : existing.actions.map((action) => String(action.executionActionId) === String(currentAction.executionActionId)
            ? mergeSceneAction(action, currentAction)
            : action);
        const detailPatch: SceneExecutionDto = {
          ...existing,
          sceneId,
          sceneName: typeof data.sceneName === 'string' ? data.sceneName : existing.sceneName,
          status,
          totalActions: typeof data.totalActions === 'number' ? data.totalActions : existing.totalActions,
          completedActions: typeof data.completedActions === 'number' ? data.completedActions : existing.completedActions,
          failedActions: typeof data.failedActions === 'number' ? data.failedActions : existing.failedActions,
          startedAt: typeof data.startedAt === 'string' || data.startedAt === null ? data.startedAt : existing.startedAt,
          completedAt: typeof data.completedAt === 'string' || data.completedAt === null ? data.completedAt : existing.completedAt,
          failureCode: typeof data.failureCode === 'string' || data.failureCode === null ? data.failureCode : existing.failureCode,
          actions,
        };
        this.queryClient.setQueryData(sceneKeys.execution(propertyId, executionId), detailPatch);
        this.queryClient.setQueryData(sceneKeys.executionStatus(propertyId, sceneId), (current: SceneExecutionDto | undefined) =>
          current ? { ...current, ...detailPatch } : current);
      }

      for (const [queryKey, page] of this.queryClient.getQueriesData<PageResponse<SceneExecutionSummaryDto>>({
        queryKey: ['owner', 'properties', propertyId, 'scene-executions'],
      })) {
        if (!page || !Array.isArray(page.content)) continue;
        const sceneScope = queryKey[4];
        if (sceneScope !== 'all' && Number(sceneScope) !== sceneId) continue;
        const filters = isRecord(queryKey[5]) ? queryKey[5] : {};
        if (typeof filters.sceneId === 'number' && filters.sceneId !== sceneId) continue;
        const row = page.content.find((item) => item.executionId === executionId);
        if (!row || row.propertyId !== propertyId) continue;
        if (typeof filters.status === 'string' && filters.status !== status && row.status !== status) {
          const recoveryKey = `${JSON.stringify(queryKey)}:${executionId}:${row.status}:${status}`;
          if (rememberBounded(this.processedSceneMembershipRecoveries, recoveryKey)) {
            void this.queryClient.invalidateQueries({ queryKey, exact: true, refetchType: 'active' });
          }
          continue;
        }
        if (!canApplySceneStatus(row.status, status, row.completedAt, data.completedAt)) continue;
        this.queryClient.setQueryData<PageResponse<SceneExecutionSummaryDto>>(queryKey, {
          ...page,
          content: page.content.map((item) => item.executionId === executionId
            ? mergeSceneSummary(item, data, status)
            : item),
        });
      }
    }

    if (applyExecutionState && terminalSceneStatuses.has(status)) {
      const completion = typeof data.completedAt === 'string' ? data.completedAt : status;
      if (rememberBounded(this.processedActivityTransitions, `scene:${executionId}:${status}:${completion}`)) {
        // Activity is a separate server-owned read model. Refresh it once at
        // the terminal transition, not for every progress update.
        void this.queryClient.invalidateQueries({ queryKey: activityKeys.property(propertyId), refetchType: 'active' });
      }
      clearSceneExecutionFlight(sceneId);
    }
  }

  private handleRuleChangedEvent(message: RealtimeMessage<unknown>): void {
    if (!this.queryClient || !ENV.realtimeEnabled || !isRecord(message.data)) return;
    const propertyId = positiveId(message.data.propertyId);
    if (!propertyId) return;
    const ruleId = positiveId(message.data.ruleId);
    const enabled = typeof message.data.enabled === 'boolean' ? message.data.enabled : undefined;
    const name = typeof message.data.name === 'string' ? message.data.name : undefined;
    const version = typeof message.data.version === 'number' ? message.data.version : undefined;
    if (ruleId && (enabled !== undefined || name !== undefined || version !== undefined)) {
      this.queryClient.setQueryData<AutomationSummaryDto[]>(automationKeys.byProperty(propertyId), (current) =>
        current?.map((automation) => automation.id === ruleId
          ? { ...automation, ...(enabled !== undefined ? { enabled } : {}), ...(name !== undefined ? { name } : {}), ...(version !== undefined ? { version } : {}) }
          : automation)
      );
      this.queryClient.setQueryData<AutomationDetailDto>(automationKeys.detail(propertyId, ruleId), (current) =>
        current
          ? { ...current, ...(enabled !== undefined ? { enabled } : {}), ...(name !== undefined ? { name } : {}), ...(version !== undefined ? { version } : {}) }
          : current
      );
    }
    void this.queryClient.invalidateQueries({ queryKey: automationKeys.byProperty(propertyId) });
    void this.queryClient.invalidateQueries({ queryKey: activityKeys.property(propertyId), refetchType: 'active' });
    if (ruleId) {
      void this.queryClient.invalidateQueries({ queryKey: automationKeys.detail(propertyId, ruleId) });
    }
  }

  private handleRuleExecutionChangedEvent(message: RealtimeMessage<unknown>): void {
    if (!this.queryClient || !ENV.realtimeEnabled || !isRecord(message.data)) return;
    const propertyId = positiveId(message.data.propertyId);
    if (!propertyId) return;
    const ruleId = positiveId(message.data.ruleId);
    void this.queryClient.invalidateQueries({ queryKey: automationKeys.executions(propertyId, ruleId ?? undefined) });
    void this.queryClient.invalidateQueries({ queryKey: automationKeys.byProperty(propertyId) });
    void this.queryClient.invalidateQueries({ queryKey: activityKeys.property(propertyId), refetchType: 'active' });
  }

  private handleScheduleChangedEvent(message: RealtimeMessage<unknown>): void {
    if (!this.queryClient || !ENV.realtimeEnabled || !isRecord(message.data)) return;
    const propertyId = positiveId(message.data.propertyId);
    if (!propertyId) return;
    const scheduleId = positiveId(message.data.scheduleId);
    if (!scheduleId) return;

    const archivedAt = message.data.archivedAt;
    if (archivedAt) {
      this.queryClient.setQueryData<ScheduleSummaryDto[]>(scheduleKeys.byProperty(propertyId), (current) =>
        current?.filter((s) => s.id !== scheduleId)
      );
      this.queryClient.removeQueries({ queryKey: scheduleKeys.detail(propertyId, scheduleId) });
      void this.queryClient.invalidateQueries({ queryKey: scheduleKeys.byProperty(propertyId) });
      return;
    }

    const enabled = typeof message.data.enabled === 'boolean' ? message.data.enabled : undefined;
    const name = typeof message.data.name === 'string' ? message.data.name : undefined;
    const version = typeof message.data.version === 'number' ? message.data.version : undefined;
    const nextRunAt = typeof message.data.nextRunAt === 'string'
      ? message.data.nextRunAt
      : message.data.nextRunAt === null
        ? null
        : undefined;
    const lastRunAt = typeof message.data.lastRunAt === 'string'
      ? message.data.lastRunAt
      : message.data.lastRunAt === null
        ? null
        : undefined;

    this.queryClient.setQueriesData<ScheduleSummaryDto[]>(
      {
        queryKey: scheduleKeys.byProperty(propertyId),
        // `scheduleKeys.byProperty` is intentionally a prefix and also
        // matches detail queries. Realtime list reconciliation must not feed
        // a detail object into the list updater.
        predicate: (query) => Array.isArray(query.state.data),
      },
      (current) =>
        current?.map((s) =>
          s.id === scheduleId
            ? {
                ...s,
                ...(enabled !== undefined ? { enabled } : {}),
                ...(name !== undefined ? { name } : {}),
                ...(version !== undefined ? { version } : {}),
                ...(nextRunAt !== undefined ? { nextRunAt } : {}),
                ...(lastRunAt !== undefined ? { lastRunAt } : {}),
              }
            : s
        )
    );
    this.queryClient.setQueryData<ScheduleDetailDto>(scheduleKeys.detail(propertyId, scheduleId), (current) =>
      current
        ? {
            ...current,
            ...(enabled !== undefined ? { enabled } : {}),
            ...(name !== undefined ? { name } : {}),
            ...(version !== undefined ? { version } : {}),
            ...(nextRunAt !== undefined ? { nextRunAt } : {}),
            ...(lastRunAt !== undefined ? { lastRunAt } : {}),
          }
        : current
    );

    void this.queryClient.invalidateQueries({ queryKey: scheduleKeys.byProperty(propertyId) });
    void this.queryClient.invalidateQueries({ queryKey: activityKeys.property(propertyId), refetchType: 'active' });
    void this.queryClient.invalidateQueries({ queryKey: scheduleKeys.detail(propertyId, scheduleId) });
  }

  private handleScheduleRunChangedEvent(message: RealtimeMessage<unknown>): void {
    if (!this.queryClient || !ENV.realtimeEnabled || !isRecord(message.data)) return;
    const propertyId = positiveId(message.data.propertyId);
    if (!propertyId) return;
    const scheduleId = positiveId(message.data.scheduleId);
    void this.queryClient.invalidateQueries({ queryKey: scheduleKeys.runs(propertyId, scheduleId ?? undefined) });
    void this.queryClient.invalidateQueries({ queryKey: scheduleKeys.byProperty(propertyId) });
    void this.queryClient.invalidateQueries({ queryKey: activityKeys.property(propertyId), refetchType: 'active' });
  }

  private handleRecommendationEvent(message: RealtimeMessage<unknown>): void {
    if (!this.queryClient || !ENV.realtimeEnabled || !isRecord(message.data)) return;
    const propertyId = positiveId(message.data.propertyId);
    if (!propertyId) return;
    void this.queryClient.invalidateQueries({ queryKey: recommendationKeys.byProperty(propertyId) });
  }

  private getKnownAuthorizedDevice(deviceId: number): OwnerDeviceDto | undefined {
    if (!this.queryClient) return undefined;
    return getIndexedAuthorizedDevice(this.queryClient, deviceId);
  }

  private isKnownAuthorizedDevice(deviceId: number): boolean {
    return this.getKnownAuthorizedDevice(deviceId) !== undefined;
  }

  private async refetchActiveDeviceQueries(): Promise<void> {
    if (!this.queryClient) return;
    await Promise.all([
      this.queryClient.refetchQueries({ queryKey: deviceKeys.all, type: 'active' }),
      this.queryClient.refetchQueries({ queryKey: ['owner', 'properties'], type: 'active' }),
      this.queryClient.refetchQueries({ queryKey: ['owner', 'rooms'], type: 'active' }),
      this.queryClient.refetchQueries({ queryKey: activityKeys.all, type: 'active' }),
    ]);
  }

  async refreshAfterAuthFailure(statusCode: number): Promise<boolean> {
    // A business 403 must not log the owner out. The stream simply remains
    // unavailable until the authenticated context changes.
    if (statusCode !== 401) return false;
    const refreshToken = await secureStorage.getItem('jwt_refresh_token');
    if (!refreshToken) return false;
    try {
      const refreshed = await authService.refreshTokens(refreshToken);
      await secureStorage.setItem('jwt_access_token', refreshed.token);
      if (refreshed.refreshToken) await secureStorage.setItem('jwt_refresh_token', refreshed.refreshToken);
      defaultTokenProvider.setToken(refreshed.token);
      return true;
    } catch {
      // Resolve the auth store lazily so device screens/tests that replace the
      // HTTP client do not eagerly initialize the session module.
      const { useAuthStore } = await import('../auth/auth-store');
      await useAuthStore.getState().logout();
      return false;
    }
  }
}

export const ownerRealtime = new OwnerRealtimeCoordinator();

export function useOwnerRealtimeStatus(): RealtimeStatus {
  return useSyncExternalStore(
    (listener) => ownerRealtime.subscribeStatus(listener),
    () => ownerRealtime.getStatus(),
    () => ownerRealtime.getStatus()
  );
}

export function configureOwnerRealtime(queryClient: QueryClient): void {
  ownerRealtime.attachQueryClient(queryClient);
}

export function getOwnerRealtimeConnectionCount(): number {
  return realtimeClient.status === 'CONNECTED' || realtimeClient.status === 'CONNECTING' ? 1 : 0;
}
