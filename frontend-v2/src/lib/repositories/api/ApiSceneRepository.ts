import { ApiError, apiFetch, extractApiArray, extractApiData } from '@/lib/api/client';
import { CreateSceneRequest, SceneAction, SceneDetail, SceneRequestAction, SceneSummary, UpdateSceneRequest } from '@/types/scene';
import { ISceneRepository } from '../interfaces';
import { normalizeSceneExecution, RawSceneExecution } from './ApiSceneExecutionRepository';
import { SceneExecution } from '@/types/scene-execution';

type RawAction = {
  id?: number | string;
  deviceId: number | string;
  deviceKey?: string | null;
  deviceDisplayName?: string | null;
  deviceType?: string | null;
  roomId?: number | string | null;
  capabilityCode: string;
  parameters?: unknown;
  executionOrder: number;
  enabled?: boolean;
};

type RawSummary = {
  id: number | string;
  propertyId: number | string;
  propertyName?: string | null;
  name: string;
  description?: string | null;
  iconKey?: string | null;
  active?: boolean;
  version?: number | string;
  actionCount?: number;
  enabledActionCount?: number;
  createdAt?: string | null;
  updatedAt?: string | null;
  actions?: RawAction[] | null;
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function parseParameters(value: unknown): Record<string, unknown> {
  if (isRecord(value)) return value;
  if (typeof value === 'string') {
    try { const parsed: unknown = JSON.parse(value); return isRecord(parsed) ? parsed : {}; } catch { return {}; }
  }
  return {};
}

function toAction(raw: RawAction): SceneAction {
  return {
    id: raw.id == null ? undefined : String(raw.id),
    deviceId: String(raw.deviceId),
    deviceKey: raw.deviceKey ?? undefined,
    deviceDisplayName: raw.deviceDisplayName ?? undefined,
    deviceType: raw.deviceType ?? undefined,
    roomId: raw.roomId == null ? null : String(raw.roomId),
    capabilityCode: raw.capabilityCode,
    parameters: parseParameters(raw.parameters),
    executionOrder: Number(raw.executionOrder),
    enabled: raw.enabled !== false,
  };
}

function toScene(raw: RawSummary): SceneDetail {
  const actions = (raw.actions ?? []).map(toAction).sort((a, b) => a.executionOrder - b.executionOrder);
  return {
    id: String(raw.id),
    propertyId: String(raw.propertyId),
    propertyName: raw.propertyName ?? '',
    name: raw.name,
    description: raw.description ?? null,
    iconKey: raw.iconKey ?? null,
    active: raw.active !== false,
    version: Number(raw.version ?? 0),
    actionCount: Number(raw.actionCount ?? actions.length),
    enabledActionCount: Number(raw.enabledActionCount ?? actions.filter((action) => action.enabled).length),
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
    actions,
  };
}

function toSummary(raw: RawSummary): SceneSummary {
  const scene = toScene(raw);
  const { actions: _actions, ...summary } = scene;
  return summary;
}

function normalizeAction(action: SceneRequestAction): SceneRequestAction {
  return {
    deviceId: Number(action.deviceId),
    capabilityCode: action.capabilityCode,
    parameters: action.parameters ?? {},
    executionOrder: Number(action.executionOrder),
    enabled: action.enabled !== false,
  };
}

export class ApiSceneRepository implements ISceneRepository {
  async list(params: { propertyId?: string; q?: string; active?: boolean } = {}): Promise<SceneSummary[]> {
    const query = new URLSearchParams();
    if (params.propertyId) query.set('propertyId', params.propertyId);
    if (params.q) query.set('q', params.q);
    if (params.active !== undefined) query.set('active', String(params.active));
    const suffix = query.toString();
    return extractApiArray<RawSummary>(await apiFetch(`/api/owner/scenes${suffix ? `?${suffix}` : ''}`)).map(toSummary);
  }

  async get(id: string): Promise<SceneDetail> {
    return toScene(extractApiData<RawSummary>(await apiFetch(`/api/owner/scenes/${encodeURIComponent(id)}`)));
  }

  async create(request: CreateSceneRequest): Promise<SceneDetail> {
    const payload = { ...request, actions: request.actions.map(normalizeAction) };
    return toScene(extractApiData<RawSummary>(await apiFetch('/api/owner/scenes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })));
  }

  async update(id: string, request: UpdateSceneRequest): Promise<SceneDetail> {
    const payload = { ...request, actions: request.actions.map(normalizeAction) };
    return toScene(extractApiData<RawSummary>(await apiFetch(`/api/owner/scenes/${encodeURIComponent(id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })));
  }

  async archive(id: string): Promise<void> {
    await apiFetch(`/api/owner/scenes/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async execute(id: string, idempotencyKey: string): Promise<SceneExecution> {
    const data = extractApiData<RawSceneExecution>(await apiFetch(`/api/owner/scenes/${encodeURIComponent(id)}/execute`, { method: 'POST', headers: { 'Idempotency-Key': idempotencyKey } }));
    if (!data || data.executionId == null) throw new ApiError('Backend returned an invalid scene execution.', 200, data);
    return normalizeSceneExecution(data);
  }
}
