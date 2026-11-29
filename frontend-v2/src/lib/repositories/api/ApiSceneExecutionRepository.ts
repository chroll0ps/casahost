import { ApiError, apiFetch, extractApiData } from '@/lib/api/client';
import {
  SceneActionStatus,
  SceneExecution,
  SceneExecutionAction,
  SceneExecutionHistoryPage,
  SceneExecutionHistoryParams,
  SceneExecutionStatus,
  SceneExecutionSummary,
} from '@/types/scene-execution';
import { ISceneExecutionRepository } from '../interfaces';

export type RawSceneExecutionAction = {
  executionActionId: number | string;
  deviceId: number | string;
  deviceKey: string;
  deviceDisplayName: string;
  deviceType?: string | null;
  roomId?: number | string | null;
  capabilityCode: string;
  parameters?: unknown;
  executionOrder: number;
  status: string;
  requestId?: string | null;
  failureCode?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
};

export type RawSceneExecution = {
  executionId: number | string;
  sceneId: number | string;
  sceneName: string;
  propertyId: number | string;
  requestedByUserId?: number | string | null;
  status: string;
  totalActions: number;
  completedActions: number;
  failedActions: number;
  startedAt?: string | null;
  completedAt?: string | null;
  failureCode?: string | null;
  failureMessage?: string | null;
  actions?: RawSceneExecutionAction[] | null;
};

type RawSummary = Omit<RawSceneExecution, 'actions'> & {
  requestedByDisplayName?: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeExecutionStatus(value: string): SceneExecutionStatus {
  if (value === 'PENDING' || value === 'RUNNING' || value === 'SUCCESS'
    || value === 'FAILED' || value === 'PARTIAL_FAILURE') return value;
  return 'FAILED';
}

function normalizeActionStatus(value: string): SceneActionStatus {
  if (value === 'PENDING' || value === 'RUNNING' || value === 'SUCCESS'
    || value === 'FAILED' || value === 'REJECTED' || value === 'TIMEOUT'
    || value === 'SKIPPED') return value;
  return 'FAILED';
}

function parseParameters(value: unknown): Record<string, unknown> {
  if (isRecord(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      return isRecord(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function toAction(raw: RawSceneExecutionAction): SceneExecutionAction {
  return {
    executionActionId: String(raw.executionActionId),
    deviceId: String(raw.deviceId),
    deviceKey: raw.deviceKey,
    deviceDisplayName: raw.deviceDisplayName,
    deviceType: raw.deviceType ?? undefined,
    roomId: raw.roomId == null ? null : String(raw.roomId),
    capabilityCode: raw.capabilityCode,
    parameters: parseParameters(raw.parameters),
    executionOrder: raw.executionOrder,
    status: normalizeActionStatus(raw.status),
    requestId: raw.requestId ?? null,
    failureCode: raw.failureCode ?? null,
    startedAt: raw.startedAt ?? null,
    completedAt: raw.completedAt ?? null,
  };
}

export function normalizeSceneExecution(raw: RawSceneExecution): SceneExecution {
  return {
    executionId: String(raw.executionId),
    sceneId: String(raw.sceneId),
    sceneName: raw.sceneName,
    propertyId: String(raw.propertyId),
    requestedByUserId: raw.requestedByUserId == null ? null : String(raw.requestedByUserId),
    status: normalizeExecutionStatus(raw.status),
    totalActions: raw.totalActions,
    completedActions: raw.completedActions,
    failedActions: raw.failedActions,
    startedAt: raw.startedAt ?? null,
    completedAt: raw.completedAt ?? null,
    failureCode: raw.failureCode ?? null,
    failureMessage: raw.failureMessage ?? null,
    actions: (raw.actions ?? []).map(toAction),
  };
}

function toSummary(raw: RawSummary): SceneExecutionSummary {
  return {
    executionId: String(raw.executionId),
    sceneId: String(raw.sceneId),
    sceneName: raw.sceneName,
    propertyId: String(raw.propertyId),
    status: normalizeExecutionStatus(raw.status),
    totalActions: raw.totalActions,
    completedActions: raw.completedActions,
    failedActions: raw.failedActions,
    requestedByUserId: raw.requestedByUserId == null ? null : String(raw.requestedByUserId),
    requestedByDisplayName: raw.requestedByDisplayName ?? null,
    startedAt: raw.startedAt ?? null,
    completedAt: raw.completedAt ?? null,
    failureCode: raw.failureCode ?? null,
  };
}

export class ApiSceneExecutionRepository implements ISceneExecutionRepository {
  async list(params: SceneExecutionHistoryParams = {}): Promise<SceneExecutionHistoryPage> {
    const query = new URLSearchParams();
    if (params.propertyId) query.set('propertyId', params.propertyId);
    if (params.sceneId) query.set('sceneId', params.sceneId);
    if (params.status) query.set('status', params.status);
    const page = Math.max(0, params.page ?? 0);
    const limit = Math.min(Math.max(1, params.limit ?? 20), 100);
    query.set('page', String(page));
    query.set('limit', String(limit));

    const body = await apiFetch<unknown>(`/api/owner/scene-executions?${query.toString()}`);
    const raw = extractApiData<unknown>(body);
    if (!isRecord(raw) || !Array.isArray(raw.content)) {
      throw new ApiError('Backend returned an invalid scene execution history page.', 200, body);
    }
    return {
      content: (raw.content as RawSummary[]).map(toSummary),
      totalElements: Number(raw.totalElements ?? 0),
      totalPages: Number(raw.totalPages ?? 0),
      size: Number(raw.size ?? limit),
      number: Number(raw.number ?? page),
      first: Boolean(raw.first ?? page === 0),
      last: Boolean(raw.last ?? true),
      numberOfElements: Number(raw.numberOfElements ?? raw.content.length),
      empty: Boolean(raw.empty ?? raw.content.length === 0),
    };
  }

  async get(id: string): Promise<SceneExecution> {
    const body = await apiFetch<unknown>(`/api/owner/scene-executions/${encodeURIComponent(id)}`);
    return normalizeSceneExecution(extractApiData<RawSceneExecution>(body));
  }
}
