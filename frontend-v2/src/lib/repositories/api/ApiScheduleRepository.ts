import { ApiError, apiFetch, extractApiArray, extractApiData } from '@/lib/api/client';
import { CreateScheduleRequest, Schedule, UpdateScheduleRequest } from '@/types/schedule';
import { IScheduleRepository } from '../interfaces';

type RawSchedule = {
  id: number | string;
  propertyId: number | string;
  propertyName?: string | null;
  sceneId: number | string;
  sceneName?: string | null;
  sceneIconKey?: string | null;
  sceneActionCount?: number;
  name: string;
  description?: string | null;
  iconKey?: string | null;
  enabled?: boolean;
  timezone: string;
  recurrenceType: Schedule['recurrenceType'];
  localTime: string;
  startDate: string;
  endDate?: string | null;
  daysOfWeek?: string[] | null;
  nextRunAt?: string | null;
  lastRunAt?: string | null;
  version?: number | string;
  createdAt?: string | null;
  updatedAt?: string | null;
};

function toSchedule(raw: RawSchedule): Schedule {
  return {
    id: String(raw.id),
    propertyId: String(raw.propertyId),
    propertyName: raw.propertyName ?? '',
    sceneId: String(raw.sceneId),
    sceneName: raw.sceneName ?? '',
    sceneIconKey: raw.sceneIconKey ?? null,
    sceneActionCount: Number(raw.sceneActionCount ?? 0),
    name: raw.name,
    description: raw.description ?? null,
    iconKey: raw.iconKey ?? null,
    enabled: raw.enabled !== false,
    timezone: raw.timezone,
    recurrenceType: raw.recurrenceType,
    localTime: raw.localTime,
    startDate: raw.startDate,
    endDate: raw.endDate ?? null,
    daysOfWeek: raw.daysOfWeek ?? [],
    nextRunAt: raw.nextRunAt ?? null,
    lastRunAt: raw.lastRunAt ?? null,
    version: Number(raw.version ?? 0),
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
  };
}

export class ApiScheduleRepository implements IScheduleRepository {
  async list(params: { propertyId?: string; enabled?: boolean } = {}): Promise<Schedule[]> {
    const query = new URLSearchParams();
    if (params.propertyId) query.set('propertyId', params.propertyId);
    if (params.enabled !== undefined) query.set('enabled', String(params.enabled));
    const suffix = query.toString();
    return extractApiArray<RawSchedule>(await apiFetch(`/api/owner/schedules${suffix ? `?${suffix}` : ''}`)).map(toSchedule);
  }

  async get(id: string): Promise<Schedule> {
    return toSchedule(extractApiData<RawSchedule>(await apiFetch(`/api/owner/schedules/${encodeURIComponent(id)}`)));
  }

  async create(request: CreateScheduleRequest): Promise<Schedule> {
    const payload = normalizeRequest(request);
    return toSchedule(extractApiData<RawSchedule>(await apiFetch('/api/owner/schedules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })));
  }

  async update(id: string, request: UpdateScheduleRequest): Promise<Schedule> {
    const payload = normalizeRequest(request);
    return toSchedule(extractApiData<RawSchedule>(await apiFetch(`/api/owner/schedules/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })));
  }

  async archive(id: string): Promise<void> {
    await apiFetch(`/api/owner/schedules/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }
}

function normalizeRequest(request: CreateScheduleRequest | UpdateScheduleRequest): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    propertyId: Number(request.propertyId),
    sceneId: Number(request.sceneId),
    name: request.name.trim(),
    enabled: request.enabled,
    timezone: request.timezone.trim(),
    recurrenceType: request.recurrenceType,
    localTime: request.localTime,
    startDate: request.startDate,
    daysOfWeek: request.daysOfWeek,
  };
  if (request.description?.trim()) payload.description = request.description.trim();
  if (request.iconKey?.trim()) payload.iconKey = request.iconKey.trim();
  if (request.endDate) payload.endDate = request.endDate;
  if ('version' in request) payload.version = request.version;
  return payload;
}
