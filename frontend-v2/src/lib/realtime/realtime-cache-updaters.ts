import { QueryClient, QueryKey } from "@tanstack/react-query";
import { OwnerRealtimeEvent } from "./realtime-events";
import { OwnerAuthorizationContext } from "@/types/permissions";
import { House, Device } from "@/types/domain";
import { SceneExecution, SceneExecutionHistoryPage, SceneExecutionHistoryParams, SceneExecutionStatus, SceneExecutionSummary } from "@/types/scene-execution";
import { Schedule, ScheduleRun, ScheduleRunHistoryPage, ScheduleRunHistoryParams, ScheduleRunStatus } from "@/types/schedule";
import { Rule, RuleExecution, RuleExecutionHistoryPage, RuleExecutionHistoryParams, RuleExecutionStatus, RuleFilters } from "@/types/rule";
import { houseKeys } from "@/hooks/useHouses";
import { recommendationKeys } from "@/lib/recommendations/keys";

// We need query keys for devices as well. Since we don't have a useDevices hook that exposes keys yet,
// we'll define a standard key structure that matches typical TanStack query architectures.
export const deviceKeys = {
  all: ['devices'] as const,
  byProperty: (propertyId: string) => [...deviceKeys.all, 'property', propertyId] as const,
  byRoom: (roomId: string) => [...deviceKeys.all, 'room', roomId] as const,
  detail: (id: string) => [...deviceKeys.all, 'detail', id] as const,
};

export const sceneExecutionKeys = {
  all: ['sceneExecutions'] as const,
  historyRoot: ['sceneExecutions', 'history'] as const,
  history: (params: SceneExecutionHistoryParams = {}) => [
    ...sceneExecutionKeys.historyRoot,
    params,
  ] as const,
  detail: (id: string) => [...sceneExecutionKeys.all, 'detail', id] as const,
};

/**
 * Reconcile the canonical POST /execute snapshot into any already-cached
 * history pages. New executions belong at the head of page zero; cached
 * contiguous pages are shifted in memory so their pagination remains coherent.
 */
export function cacheSubmittedSceneExecution(queryClient: QueryClient, execution: SceneExecution): void {
  queryClient.setQueryData<SceneExecution>(sceneExecutionKeys.detail(execution.executionId), execution);

  const summary: SceneExecutionSummary = {
    executionId: execution.executionId,
    sceneId: execution.sceneId,
    sceneName: execution.sceneName,
    propertyId: execution.propertyId,
    status: execution.status,
    totalActions: execution.totalActions,
    completedActions: execution.completedActions,
    failedActions: execution.failedActions,
    requestedByUserId: execution.requestedByUserId ?? null,
    startedAt: execution.startedAt ?? null,
    completedAt: execution.completedAt ?? null,
    failureCode: execution.failureCode ?? null,
  };

  type CachedPage = {
    queryKey: QueryKey;
    params: SceneExecutionHistoryParams;
    data: SceneExecutionHistoryPage;
    pageNumber: number;
    pageSize: number;
  };
  const groups = new Map<string, Map<number, CachedPage>>();

  for (const [queryKey, data] of queryClient.getQueriesData<SceneExecutionHistoryPage>({
    queryKey: sceneExecutionKeys.historyRoot,
  })) {
    if (!data || !Array.isArray(data.content)) continue;
    const params = queryKey[2] && typeof queryKey[2] === 'object'
      ? queryKey[2] as SceneExecutionHistoryParams
      : {};
    if (params.propertyId && params.propertyId !== execution.propertyId) continue;
    if (params.sceneId && params.sceneId !== execution.sceneId) continue;
    if (params.status && params.status !== execution.status) continue;

    const pageNumber = Number.isInteger(params.page) ? params.page! : data.number;
    const pageSize = data.size > 0 ? data.size : (params.limit ?? 20);
    const groupKey = JSON.stringify({
      propertyId: params.propertyId ?? null,
      sceneId: params.sceneId ?? null,
      status: params.status ?? null,
      limit: pageSize,
    });
    const pages = groups.get(groupKey) ?? new Map<number, CachedPage>();
    pages.set(pageNumber, { queryKey, params, data, pageNumber, pageSize });
    groups.set(groupKey, pages);
  }

  for (const pages of groups.values()) {
    const orderedPages = [...pages.values()].sort((left, right) => left.pageNumber - right.pageNumber);
    const existingPage = orderedPages.find((entry) => entry.data.content.some(
      (row) => row.executionId === execution.executionId,
    ));
    if (existingPage) {
      // Idempotent POST replay or a fast SSE event may mean the row is already
      // cached. Patch it in place and remove any accidental duplicate copies.
      let retained = false;
      for (const entry of orderedPages) {
        let rowPatched = false;
        const content = entry.data.content.flatMap((row) => {
          if (row.executionId !== execution.executionId) return [row];
          if (retained) return [];
          retained = true;
          rowPatched = true;
          return [{ ...row, ...summary }];
        });
        if (rowPatched || content.length !== entry.data.content.length) {
          queryClient.setQueryData<SceneExecutionHistoryPage>(entry.queryKey, { ...entry.data, content });
        }
      }
      continue;
    }

    const firstPage = pages.get(0);
    if (!firstPage) continue;

    // The POST just created/accepted this execution, so it sorts ahead of
    // the previously loaded page-zero rows (server history is requestedAt DESC).
    const nextTotalElements = firstPage.data.totalElements + 1;
    const nextTotalPages = Math.ceil(nextTotalElements / firstPage.pageSize);
    let carry: SceneExecutionSummary | undefined = summary;
    let expectedPage = 0;

    for (const entry of orderedPages) {
      // Only shift a contiguous cached window. A gap means later cached pages
      // remain untouched and will follow their normal stale/manual/reconnect
      // recovery path when opened.
      if (entry.pageNumber !== expectedPage) break;
      const contentWithoutDuplicate = entry.data.content.filter((row) => row.executionId !== execution.executionId);
      const nextContent: SceneExecutionSummary[] = carry
        ? [carry, ...contentWithoutDuplicate]
        : contentWithoutDuplicate;
      const overflow: SceneExecutionSummary | undefined = nextContent.length > entry.pageSize
        ? nextContent.pop()
        : undefined;
      queryClient.setQueryData<SceneExecutionHistoryPage>(entry.queryKey, {
        ...entry.data,
        content: nextContent,
        totalElements: nextTotalElements,
        totalPages: nextTotalPages,
        numberOfElements: nextContent.length,
        first: entry.pageNumber === 0,
        last: entry.pageNumber >= nextTotalPages - 1,
        empty: nextContent.length === 0,
      });
      carry = overflow;
      expectedPage += 1;
    }
  }
}

export const scheduleKeys = {
  all: ['schedules'] as const,
  list: (params: { propertyId?: string; enabled?: boolean } = {}) => [...scheduleKeys.all, 'list', params] as const,
  detail: (id: string) => [...scheduleKeys.all, 'detail', id] as const,
};

export const scheduleRunKeys = {
  all: ['schedule-runs'] as const,
  historyRoot: ['schedule-runs', 'history'] as const,
  history: (params: ScheduleRunHistoryParams = {}) => [...scheduleRunKeys.historyRoot, params] as const,
  detail: (id: string) => [...scheduleRunKeys.all, 'detail', id] as const,
};

export const ruleKeys = {
  all: ['rules'] as const,
  list: (params: RuleFilters = {}) => [...ruleKeys.all, 'list', params] as const,
  detail: (id: string) => [...ruleKeys.all, 'detail', id] as const,
};

export const ruleExecutionKeys = {
  all: ['rule-executions'] as const,
  historyRoot: ['rule-executions', 'history'] as const,
  history: (params: RuleExecutionHistoryParams = {}) => [...ruleExecutionKeys.historyRoot, params] as const,
  detail: (id: string) => [...ruleExecutionKeys.all, 'detail', id] as const,
};

const sceneMembershipRecoveries = new Set<string>();

function rememberSceneMembershipRecovery(key: string): boolean {
  if (sceneMembershipRecoveries.has(key)) return false;
  if (sceneMembershipRecoveries.size >= 500) {
    const oldest = sceneMembershipRecoveries.values().next().value;
    if (oldest) sceneMembershipRecoveries.delete(oldest);
  }
  sceneMembershipRecoveries.add(key);
  return true;
}

export function clearRealtimeCacheUpdaterState(): void {
  sceneMembershipRecoveries.clear();
}

export function updateCacheForEvent(
  event: OwnerRealtimeEvent,
  queryClient: QueryClient,
  context: OwnerAuthorizationContext
) {
  switch (event.type) {
    case "DEVICE_ONLINE":
    case "DEVICE_OFFLINE":
      handleDeviceStatusChange(event, queryClient);
      break;
    case "DEVICE_STATE_CHANGED":
      handleDeviceStateChange(event, queryClient);
      break;
    case "DEVICE_TELEMETRY_UPDATED":
      handleDeviceTelemetryChange(event, queryClient);
      break;
    case "SCENE_EXECUTION_CHANGED":
      handleSceneExecutionChange(event, queryClient);
      break;
    case "SCHEDULE_CHANGED":
      handleScheduleChange(event, queryClient);
      break;
    case "SCHEDULE_RUN_CHANGED":
      handleScheduleRunChange(event, queryClient);
      break;
    case "RULE_CHANGED":
      handleRuleChange(event, queryClient);
      break;
    case "RULE_EXECUTION_CHANGED":
      handleRuleExecutionChange(event, queryClient);
      break;
    case "RECOMMENDATION_CREATED":
    case "RECOMMENDATION_UPDATED":
      if (event.propertyId) queryClient.invalidateQueries({ queryKey: recommendationKeys.list(event.propertyId) });
      break;
    case "ASSISTANT_TURN_COMPLETED":
    case "ASSISTANT_PROPOSAL_UPDATED":
    case "ASSISTANT_PROPOSAL_EXPIRED":
    case "ASSISTANT_WORKFLOW_PROGRESS":
    case "ASSISTANT_WORKFLOW_COMPLETED":
    case "INTELLIGENCE_UPDATED":
      // Assistant state is server-authoritative. Invalidate the bounded
      // conversation query so pending proposals/workflow progress resume
      // through the existing repository and never rely on event payloads.
      queryClient.invalidateQueries({
        queryKey: event.propertyId ? ['assistant', 'state', event.propertyId] : ['assistant'],
      });
      break;
    case "CONTROLLER_ONLINE":
    case "CONTROLLER_OFFLINE":
      queryClient.invalidateQueries({ queryKey: deviceKeys.all });
      break;
    case "AUTHORIZATION_CHANGED":
      handleAuthorizationChanged(event, queryClient, context);
      break;
    case "ENERGY_UPDATED":
    case "SECURITY_STATUS_CHANGED":
    case "ROOM_ENVIRONMENT_UPDATED":
    case "ALERT_CREATED":
    case "ALERT_UPDATED":
    case "ALERT_RESOLVED":
    case "ACCESS_PASS_STATUS_CHANGED":
      // Invalidate relevant queries for now. A more granular approach would use setQueryData.
      if (event.propertyId) {
        queryClient.invalidateQueries({ queryKey: houseKeys.detail(event.propertyId) });
      }
      break;
  }
}

function handleRuleChange(event: OwnerRealtimeEvent, queryClient: QueryClient) {
  const payload = asRecord(event.payload) ?? {};
  const ruleId = payload.ruleId == null ? undefined : String(payload.ruleId);
  if (!ruleId) return;

  const merge = (old: Rule): Rule => {
    if (typeof payload.version === 'number' && old.version > payload.version) return old;
    return {
      ...old,
      ...(typeof payload.name === 'string' ? { name: payload.name } : {}),
      ...(typeof payload.enabled === 'boolean' ? { enabled: payload.enabled } : {}),
      ...(typeof payload.version === 'number' ? { version: payload.version } : {}),
      ...(payload.updatedAt === null || typeof payload.updatedAt === 'string' ? { updatedAt: payload.updatedAt as string | null } : {}),
    };
  };

  queryClient.setQueryData<Rule>(ruleKeys.detail(ruleId), (old) => old ? merge(old) : old);
  for (const [queryKey, data] of queryClient.getQueriesData<unknown>({ queryKey: ruleKeys.all })) {
    if (!Array.isArray(data)) continue;
    const rules = data as Rule[];
    if (rules.some((rule) => rule.id === ruleId)) {
      queryClient.setQueryData<Rule[]>(queryKey, rules.map((rule) => rule.id === ruleId ? merge(rule) : rule));
    }
  }
  // Archive and property changes can affect membership/order; the durable
  // Rule list remains authoritative after this targeted invalidation.
  queryClient.invalidateQueries({ queryKey: ruleKeys.all });
}

function handleRuleExecutionChange(event: OwnerRealtimeEvent, queryClient: QueryClient) {
  const payload = asRecord(event.payload) ?? {};
  const executionId = payload.ruleExecutionId == null ? undefined : String(payload.ruleExecutionId);
  if (!executionId) return;

  queryClient.setQueryData<RuleExecution>(ruleExecutionKeys.detail(executionId), (old) => mergeRuleExecution(old, payload, executionId));
  for (const [queryKey, data] of queryClient.getQueriesData<RuleExecutionHistoryPage>({ queryKey: ruleExecutionKeys.historyRoot })) {
    if (!data || !Array.isArray(data.content)) continue;
    if (data.content.some((execution) => execution.id === executionId)) {
      queryClient.setQueryData<RuleExecutionHistoryPage>(queryKey, {
        ...data,
        content: data.content.map((execution) => execution.id === executionId ? mergeRuleExecution(execution, payload, executionId) : execution),
      });
    }
  }
  // A newly claimed execution may be before the current page; refetch only
  // Rule execution history, never unrelated Owner resources.
  queryClient.invalidateQueries({ queryKey: ruleExecutionKeys.historyRoot });
}

function mergeRuleExecution(old: RuleExecution | undefined, payload: Record<string, unknown>, executionId: string): RuleExecution {
  const statuses: RuleExecutionStatus[] = ['CLAIMED', 'TRIGGERED', 'SUCCESS', 'FAILED', 'SKIPPED'];
  const incomingStatus = typeof payload.status === 'string' && statuses.includes(payload.status as RuleExecutionStatus)
    ? payload.status as RuleExecutionStatus : undefined;
  const incomingUpdatedAt = typeof payload.updatedAt === 'string' ? Date.parse(payload.updatedAt) : NaN;
  const oldUpdatedAt = old?.updatedAt ? Date.parse(old.updatedAt) : NaN;
  const rank: Record<RuleExecutionStatus, number> = { CLAIMED: 0, TRIGGERED: 1, SUCCESS: 2, FAILED: 2, SKIPPED: 2 };
  if (old && Number.isFinite(incomingUpdatedAt) && Number.isFinite(oldUpdatedAt) && incomingUpdatedAt < oldUpdatedAt) return old;
  if (old && incomingStatus && rank[incomingStatus] < rank[old.status]) return old;
  if (!old) {
    return {
      id: executionId,
      ruleId: String(payload.ruleId ?? ''),
      ruleName: typeof payload.ruleName === 'string' ? payload.ruleName : null,
      ruleIconKey: typeof payload.ruleIconKey === 'string' ? payload.ruleIconKey : null,
      propertyId: String(payload.propertyId ?? ''),
      propertyName: typeof payload.propertyName === 'string' ? payload.propertyName : null,
      triggerType: payload.triggerType === 'TELEMETRY_THRESHOLD' || payload.triggerType === 'DEVICE_STATE_CHANGED' ? payload.triggerType : null,
      triggeredAt: typeof payload.triggeredAt === 'string' ? payload.triggeredAt : new Date().toISOString(),
      triggerSnapshot: asRecord(payload.triggerSnapshot) ?? null,
      status: incomingStatus ?? 'CLAIMED',
      sceneExecutionId: payload.sceneExecutionId == null ? null : String(payload.sceneExecutionId),
      failureCode: typeof payload.failureCode === 'string' ? payload.failureCode : null,
      failureMessage: typeof payload.failureMessage === 'string' ? payload.failureMessage : null,
      startedAt: typeof payload.startedAt === 'string' ? payload.startedAt : null,
      completedAt: typeof payload.completedAt === 'string' ? payload.completedAt : null,
      createdAt: typeof payload.createdAt === 'string' ? payload.createdAt : null,
      updatedAt: typeof payload.updatedAt === 'string' ? payload.updatedAt : null,
      triggerSequence: typeof payload.triggerSequence === 'number' ? payload.triggerSequence : null,
    };
  }
  return {
    ...old,
    ...(typeof payload.ruleName === 'string' ? { ruleName: payload.ruleName } : {}),
    ...(typeof payload.ruleIconKey === 'string' ? { ruleIconKey: payload.ruleIconKey } : {}),
    ...(typeof payload.propertyName === 'string' ? { propertyName: payload.propertyName } : {}),
    ...(incomingStatus ? { status: incomingStatus } : {}),
    ...(payload.triggerSnapshot === null || asRecord(payload.triggerSnapshot) ? { triggerSnapshot: asRecord(payload.triggerSnapshot) ?? null } : {}),
    ...(payload.sceneExecutionId === null || typeof payload.sceneExecutionId === 'number' || typeof payload.sceneExecutionId === 'string' ? { sceneExecutionId: payload.sceneExecutionId == null ? null : String(payload.sceneExecutionId) } : {}),
    ...(payload.failureCode === null || typeof payload.failureCode === 'string' ? { failureCode: payload.failureCode as string | null } : {}),
    ...(payload.failureMessage === null || typeof payload.failureMessage === 'string' ? { failureMessage: payload.failureMessage as string | null } : {}),
    ...(payload.startedAt === null || typeof payload.startedAt === 'string' ? { startedAt: payload.startedAt as string | null } : {}),
    ...(payload.completedAt === null || typeof payload.completedAt === 'string' ? { completedAt: payload.completedAt as string | null } : {}),
    ...(payload.updatedAt === null || typeof payload.updatedAt === 'string' ? { updatedAt: payload.updatedAt as string | null } : {}),
  };
}

function handleScheduleChange(event: OwnerRealtimeEvent, queryClient: QueryClient) {
  const payload = asRecord(event.payload) ?? {};
  const scheduleId = payload?.scheduleId == null ? undefined : String(payload.scheduleId);
  if (!scheduleId) return;

  queryClient.setQueryData<Schedule>(scheduleKeys.detail(scheduleId), (old) => {
    if (!old) return old;
    if (typeof payload.version === 'number' && old.version > payload.version) return old;
    return {
      ...old,
      ...(typeof payload.name === 'string' ? { name: payload.name } : {}),
      ...(typeof payload.enabled === 'boolean' ? { enabled: payload.enabled } : {}),
      ...(payload.nextRunAt === null || typeof payload.nextRunAt === 'string' ? { nextRunAt: payload.nextRunAt as string | null } : {}),
      ...(payload.lastRunAt === null || typeof payload.lastRunAt === 'string' ? { lastRunAt: payload.lastRunAt as string | null } : {}),
      ...(typeof payload.version === 'number' ? { version: payload.version } : {}),
      ...(payload.updatedAt === null || typeof payload.updatedAt === 'string' ? { updatedAt: payload.updatedAt as string | null } : {}),
    };
  });

  for (const [queryKey, data] of queryClient.getQueriesData<unknown>({ queryKey: scheduleKeys.all })) {
    if (!Array.isArray(data)) continue;
    const schedules = data as Schedule[];
    if (!schedules.some((schedule) => schedule.id === scheduleId)) continue;
    queryClient.setQueryData<Schedule[]>(queryKey, schedules.map((schedule) => (
      schedule.id === scheduleId
        ? { ...schedule, ...(typeof payload.name === 'string' ? { name: payload.name } : {}), ...(typeof payload.enabled === 'boolean' ? { enabled: payload.enabled } : {}), ...(payload.nextRunAt === null || typeof payload.nextRunAt === 'string' ? { nextRunAt: payload.nextRunAt as string | null } : {}), ...(payload.lastRunAt === null || typeof payload.lastRunAt === 'string' ? { lastRunAt: payload.lastRunAt as string | null } : {}) }
        : schedule
    )));
  }
}

function handleScheduleRunChange(event: OwnerRealtimeEvent, queryClient: QueryClient) {
  const payload = asRecord(event.payload) ?? {};
  const runId = payload?.scheduleRunId == null ? undefined : String(payload.scheduleRunId);
  const scheduleId = payload?.scheduleId == null ? undefined : String(payload.scheduleId);
  if (!runId) return;

  queryClient.setQueryData<ScheduleRun>(scheduleRunKeys.detail(runId), (old) => {
    if (!old) return old;
    return mergeScheduleRun(old, payload);
  });

  for (const [queryKey, data] of queryClient.getQueriesData<ScheduleRunHistoryPage>({ queryKey: scheduleRunKeys.historyRoot })) {
    if (!data || !Array.isArray(data.content)) continue;
    if (!data.content.some((run) => run.id === runId)) continue;
    queryClient.setQueryData<ScheduleRunHistoryPage>(queryKey, {
      ...data,
      content: data.content.map((run) => run.id === runId ? mergeScheduleRun(run, payload) : run),
    });
  }
  // New runs may belong before the current page and status transitions can
  // change ordering. Durable history remains authoritative on refetch.
  queryClient.invalidateQueries({ queryKey: scheduleRunKeys.historyRoot });
  if (scheduleId) {
    queryClient.invalidateQueries({ queryKey: scheduleKeys.detail(scheduleId) });
    queryClient.invalidateQueries({ queryKey: scheduleKeys.all });
  }
}

function mergeScheduleRun(old: ScheduleRun, payload: Record<string, unknown>): ScheduleRun {
  const incomingStatus = typeof payload.status === 'string' ? payload.status as ScheduleRunStatus : undefined;
  const incomingUpdatedAt = typeof payload.updatedAt === 'string' ? Date.parse(payload.updatedAt) : NaN;
  const oldUpdatedAt = old.updatedAt ? Date.parse(old.updatedAt) : NaN;
  if (Number.isFinite(incomingUpdatedAt) && Number.isFinite(oldUpdatedAt) && incomingUpdatedAt < oldUpdatedAt) return old;
  const rank: Record<ScheduleRunStatus, number> = {
    PENDING: 0, CLAIMED: 1, TRIGGERED: 2, SUCCESS: 3, FAILED: 3, SKIPPED: 3,
  };
  if (incomingStatus && rank[incomingStatus] < rank[old.status]) return old;
  return {
    ...old,
    ...(payload.scheduleId == null ? {} : { scheduleId: String(payload.scheduleId) }),
    ...(typeof payload.scheduleName === 'string' ? { scheduleName: payload.scheduleName } : {}),
    ...(payload.propertyId == null ? {} : { propertyId: String(payload.propertyId) }),
    ...(typeof payload.propertyName === 'string' ? { propertyName: payload.propertyName } : {}),
    ...(payload.plannedAt === null || typeof payload.plannedAt === 'string' ? { plannedAt: payload.plannedAt as string } : {}),
    ...(payload.claimedAt === null || typeof payload.claimedAt === 'string' ? { claimedAt: payload.claimedAt as string | null } : {}),
    ...(payload.startedAt === null || typeof payload.startedAt === 'string' ? { startedAt: payload.startedAt as string | null } : {}),
    ...(payload.completedAt === null || typeof payload.completedAt === 'string' ? { completedAt: payload.completedAt as string | null } : {}),
    ...(incomingStatus && ['PENDING', 'CLAIMED', 'TRIGGERED', 'SUCCESS', 'FAILED', 'SKIPPED'].includes(incomingStatus) ? { status: incomingStatus } : {}),
    ...(payload.sceneExecutionId === null || typeof payload.sceneExecutionId === 'number' || typeof payload.sceneExecutionId === 'string' ? { sceneExecutionId: payload.sceneExecutionId == null ? null : String(payload.sceneExecutionId) } : {}),
    ...(payload.failureCode === null || typeof payload.failureCode === 'string' ? { failureCode: payload.failureCode as string | null } : {}),
    ...(payload.failureMessage === null || typeof payload.failureMessage === 'string' ? { failureMessage: payload.failureMessage as string | null } : {}),
    ...(payload.updatedAt === null || typeof payload.updatedAt === 'string' ? { updatedAt: payload.updatedAt as string | null } : {}),
  };
}

function handleSceneExecutionChange(event: OwnerRealtimeEvent, queryClient: QueryClient) {
  const payload = asRecord(event.payload);
  if (!payload || payload.executionId == null) return;

  const executionId = String(payload.executionId);
  const currentAction = asRecord(payload.currentAction);
  const status = isSceneExecutionStatus(payload.status) ? payload.status : undefined;
  if (!status) return;
  const terminalActionStatuses = new Set(['SUCCESS', 'FAILED', 'REJECTED', 'TIMEOUT', 'SKIPPED']);

  queryClient.setQueryData<SceneExecution>(sceneExecutionKeys.detail(executionId), (old) => {
    if (!old) return old;
    if (!shouldApplySceneStatus(old.status, status, old.completedAt, payload.completedAt)) return old;

    const updatedActions = currentAction?.executionActionId == null
      ? old.actions
      : old.actions.map((action) => String(action.executionActionId) === String(currentAction.executionActionId)
        ? (() => {
          const incomingActionStatus = isSceneActionStatus(currentAction.status) ? currentAction.status : undefined;
          const preserveTerminalAction = terminalActionStatuses.has(action.status)
            && incomingActionStatus !== undefined
            && (!terminalActionStatuses.has(incomingActionStatus) || incomingActionStatus !== action.status);
          return {
            ...action,
            ...(currentAction.deviceId == null ? {} : { deviceId: String(currentAction.deviceId) }),
            ...(typeof currentAction.deviceName === 'string' ? { deviceDisplayName: currentAction.deviceName } : {}),
            ...(typeof currentAction.capabilityCode === 'string' ? { capabilityCode: currentAction.capabilityCode } : {}),
            ...(typeof currentAction.executionOrder === 'number' ? { executionOrder: currentAction.executionOrder } : {}),
            ...(incomingActionStatus && !preserveTerminalAction ? { status: incomingActionStatus } : {}),
            ...(currentAction.requestId == null ? {} : { requestId: String(currentAction.requestId) }),
          };
        })()
        : action);

    return {
      ...old,
      ...(typeof payload.sceneId === 'number' || typeof payload.sceneId === 'string' ? { sceneId: String(payload.sceneId) } : {}),
      ...(typeof payload.sceneName === 'string' ? { sceneName: payload.sceneName } : {}),
      ...(typeof payload.propertyId === 'number' || typeof payload.propertyId === 'string' ? { propertyId: String(payload.propertyId) } : {}),
      status,
      ...(typeof payload.totalActions === 'number' ? { totalActions: payload.totalActions } : {}),
      ...(typeof payload.completedActions === 'number' ? { completedActions: payload.completedActions } : {}),
      ...(typeof payload.failedActions === 'number' ? { failedActions: payload.failedActions } : {}),
      ...(typeof payload.failureCode === 'string' || payload.failureCode === null ? { failureCode: payload.failureCode as string | null } : {}),
      ...(typeof payload.startedAt === 'string' || payload.startedAt === null ? { startedAt: payload.startedAt as string | null } : {}),
      ...(typeof payload.completedAt === 'string' || payload.completedAt === null ? { completedAt: payload.completedAt as string | null } : {}),
      actions: updatedActions,
    };
  });

  // Scene events carry the complete execution summary needed by history rows.
  // Patch only pages that already contain this execution: inserting a missing
  // row could violate server pagination/order, while invalidating every page
  // on every lifecycle transition caused a REST waterfall.
  const propertyId = payload.propertyId == null ? undefined : String(payload.propertyId);
  const sceneId = payload.sceneId == null ? undefined : String(payload.sceneId);
  for (const [queryKey, data] of queryClient.getQueriesData<SceneExecutionHistoryPage>({
    queryKey: sceneExecutionKeys.historyRoot,
  })) {
    if (!data || !Array.isArray(data.content)) continue;
    const params = queryKey[2] && typeof queryKey[2] === 'object'
      ? queryKey[2] as SceneExecutionHistoryParams
      : {};
    if (params.propertyId && propertyId && params.propertyId !== propertyId) continue;
    if (params.sceneId && sceneId && params.sceneId !== sceneId) continue;

    const existing = data.content.find((item) => item.executionId === executionId);
    if (!existing || (propertyId && existing.propertyId !== propertyId)) continue;

    // A status-filtered page can lose an item when its status changes. The
    // event cannot supply the next row needed to fill that page, so recover
    // only that exact query instead of refreshing every history filter.
    if (params.status && params.status !== status && existing.status !== status) {
      const recoveryKey = `${JSON.stringify(queryKey)}:${executionId}:${existing.status}:${status}`;
      if (rememberSceneMembershipRecovery(recoveryKey)) {
        void queryClient.invalidateQueries({ queryKey, exact: true, refetchType: 'active' });
      }
      continue;
    }

    if (!shouldApplySceneStatus(existing.status, status, existing.completedAt, payload.completedAt)) continue;
    queryClient.setQueryData<SceneExecutionHistoryPage>(queryKey, {
      ...data,
      content: data.content.map((item) => item.executionId === executionId
        ? mergeSceneExecutionSummary(item, payload, status)
        : item),
    });
  }
}

const sceneStatusRank: Record<SceneExecutionStatus, number> = {
  PENDING: 0,
  RUNNING: 1,
  SUCCESS: 2,
  FAILED: 2,
  PARTIAL_FAILURE: 2,
};

function isSceneExecutionStatus(value: unknown): value is SceneExecutionStatus {
  return value === 'PENDING' || value === 'RUNNING' || value === 'SUCCESS'
    || value === 'FAILED' || value === 'PARTIAL_FAILURE';
}

function isSceneActionStatus(value: unknown): value is SceneExecution['actions'][number]['status'] {
  return value === 'PENDING' || value === 'RUNNING' || value === 'SUCCESS'
    || value === 'FAILED' || value === 'REJECTED' || value === 'TIMEOUT' || value === 'SKIPPED';
}

function shouldApplySceneStatus(
  currentStatus: SceneExecutionStatus,
  incomingStatus: SceneExecutionStatus,
  currentCompletedAt?: string | null,
  incomingCompletedAt?: unknown,
): boolean {
  if (sceneStatusRank[incomingStatus] < sceneStatusRank[currentStatus]) return false;
  if (sceneStatusRank[currentStatus] < 2 || sceneStatusRank[incomingStatus] < 2) return true;
  if (incomingStatus === currentStatus) {
    if (typeof incomingCompletedAt !== 'string' || !currentCompletedAt) return true;
    return Date.parse(incomingCompletedAt) >= Date.parse(currentCompletedAt);
  }

  // Conflicting terminal outcomes are not ordered by status. Only accept one
  // when the domain-provided completion timestamps establish it is newer.
  if (typeof incomingCompletedAt !== 'string' || !currentCompletedAt) return false;
  return Date.parse(incomingCompletedAt) > Date.parse(currentCompletedAt);
}

function mergeSceneExecutionSummary(
  old: SceneExecutionSummary,
  payload: Record<string, unknown>,
  status: SceneExecutionStatus,
): SceneExecutionSummary {
  return {
    ...old,
    ...(typeof payload.sceneName === 'string' ? { sceneName: payload.sceneName } : {}),
    status,
    ...(typeof payload.totalActions === 'number' ? { totalActions: payload.totalActions } : {}),
    ...(typeof payload.completedActions === 'number' ? { completedActions: payload.completedActions } : {}),
    ...(typeof payload.failedActions === 'number' ? { failedActions: payload.failedActions } : {}),
    ...(typeof payload.startedAt === 'string' || payload.startedAt === null ? { startedAt: payload.startedAt as string | null } : {}),
    ...(typeof payload.completedAt === 'string' || payload.completedAt === null ? { completedAt: payload.completedAt as string | null } : {}),
    ...(typeof payload.failureCode === 'string' || payload.failureCode === null ? { failureCode: payload.failureCode as string | null } : {}),
  };
}

function handleDeviceStatusChange(event: OwnerRealtimeEvent, queryClient: QueryClient) {
  if (!event.deviceId) return;
  const isOnline = event.type === "DEVICE_ONLINE";

  // Update detailed device cache
  queryClient.setQueryData<Device>(deviceKeys.detail(event.deviceId), (old) => {
    if (!old) return old;
    return { ...old, status: isOnline ? "online" : "offline" };
  });

  // Update property device lists if propertyId is known
  if (event.propertyId) {
    queryClient.setQueryData<Device[]>(deviceKeys.byProperty(event.propertyId), (old) => {
      if (!old) return old;
      return old.map(d => d.id === event.deviceId ? { ...d, status: isOnline ? "online" : "offline" } : d);
    });

    // Update house stats (devicesOnline count)
    queryClient.setQueryData<House>(houseKeys.detail(event.propertyId), (old) => {
      if (!old || !old.stats) return old;
      const change = isOnline ? 1 : -1;
      return {
        ...old,
        stats: {
          ...old.stats,
          devicesOnline: Math.max(0, Math.min(old.stats.devicesTotal, old.stats.devicesOnline + change))
        }
      };
    });
  }
}

function handleDeviceStateChange(event: OwnerRealtimeEvent, queryClient: QueryClient) {
  if (!event.deviceId || !event.payload) return;

  const payloadObj = typeof event.payload === 'object' && event.payload !== null ? event.payload : {};

  queryClient.setQueryData<Device>(deviceKeys.detail(event.deviceId), (old) => {
    if (!old) return old;
    return { 
      ...old, 
      properties: {
        ...old.properties,
        ...payloadObj
      }
    };
  });

  if (event.propertyId) {
    queryClient.setQueryData<Device[]>(deviceKeys.byProperty(event.propertyId), (old) => {
      if (!old) return old;
      return old.map(d => d.id === event.deviceId ? { 
        ...d, 
        properties: {
          ...d.properties,
          ...payloadObj
        } 
      } : d);
    });
  }

  // DEVICE_STATE_CHANGED already contains the committed state.  Update all
  // cached device collections in place so a confirmed toggle renders without
  // waiting for an unrelated device-list refetch.
  for (const [queryKey, data] of queryClient.getQueriesData<unknown>({ queryKey: deviceKeys.all })) {
    if (!Array.isArray(data)) continue;
    const devices = data as Device[];
    if (!devices.some((device) => device.id === event.deviceId)) continue;
    queryClient.setQueryData<Device[]>(queryKey, devices.map((device) => (
      device.id === event.deviceId
        ? { ...device, properties: { ...device.properties, ...payloadObj } }
        : device
    )));
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : undefined;
    } catch {
      return undefined;
    }
  }

  return undefined;
}

function telemetryProperties(payload: unknown): Record<string, unknown> {
  const record = asRecord(payload);
  if (!record) return {};

  const nestedTelemetry = asRecord(record.telemetry);
  return nestedTelemetry ?? record;
}

function mergeTelemetry(device: Device, properties: Record<string, unknown>): Device {
  return {
    ...device,
    properties: {
      ...device.properties,
      ...properties,
    },
  };
}

function handleDeviceTelemetryChange(event: OwnerRealtimeEvent, queryClient: QueryClient) {
  if (!event.deviceId || !event.payload) return;

  const properties = telemetryProperties(event.payload);
  if (Object.keys(properties).length === 0) return;

  queryClient.setQueryData<Device>(deviceKeys.detail(event.deviceId), (old) => {
    if (!old) return old;
    return mergeTelemetry(old, properties);
  });

  // Telemetry events may not include propertyId. Update any already-cached
  // device collection so list/detail views stay consistent without a refetch.
  for (const [queryKey, data] of queryClient.getQueriesData<unknown>({ queryKey: deviceKeys.all })) {
    if (!Array.isArray(data)) continue;

    const devices = data as Device[];
    if (!devices.some((device) => device.id === event.deviceId)) continue;

    queryClient.setQueryData<Device[]>(queryKey, devices.map((device) => (
      device.id === event.deviceId ? mergeTelemetry(device, properties) : device
    )));
  }
}

function handleAuthorizationChanged(event: OwnerRealtimeEvent, queryClient: QueryClient, context: OwnerAuthorizationContext) {
  // If authorization changes, the safest operation is to invalidate critical active data
  // so the UI refetches and evaluates the new rules.
  queryClient.invalidateQueries({ queryKey: houseKeys.all });
  queryClient.invalidateQueries({ queryKey: deviceKeys.all });
  // Also we should trigger a re-evaluation of the auth context if we had a dedicated query for it
}
