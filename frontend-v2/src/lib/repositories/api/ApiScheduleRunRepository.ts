import { ApiError, apiFetch, extractApiData } from '@/lib/api/client';
import { ScheduleRun, ScheduleRunHistoryPage, ScheduleRunHistoryParams, ScheduleRunStatus } from '@/types/schedule';
import { IScheduleRunRepository } from '../interfaces';

type RawScheduleRun = {
  id: number | string;
  scheduleId: number | string;
  scheduleName?: string | null;
  propertyId: number | string;
  propertyName?: string | null;
  plannedAt: string;
  claimedAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  status: string;
  sceneExecutionId?: number | string | null;
  failureCode?: string | null;
  failureMessage?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

const statuses: ScheduleRunStatus[] = ['PENDING', 'CLAIMED', 'TRIGGERED', 'SUCCESS', 'FAILED', 'SKIPPED'];

function normalizeStatus(value: string): ScheduleRunStatus {
  return statuses.includes(value as ScheduleRunStatus) ? value as ScheduleRunStatus : 'FAILED';
}

function toScheduleRun(raw: RawScheduleRun): ScheduleRun {
  return {
    id: String(raw.id),
    scheduleId: String(raw.scheduleId),
    scheduleName: raw.scheduleName ?? '',
    propertyId: String(raw.propertyId),
    propertyName: raw.propertyName ?? '',
    plannedAt: raw.plannedAt,
    claimedAt: raw.claimedAt ?? null,
    startedAt: raw.startedAt ?? null,
    completedAt: raw.completedAt ?? null,
    status: normalizeStatus(raw.status),
    sceneExecutionId: raw.sceneExecutionId == null ? null : String(raw.sceneExecutionId),
    failureCode: raw.failureCode ?? null,
    failureMessage: raw.failureMessage ?? null,
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toPage(raw: unknown, page: number, limit: number): ScheduleRunHistoryPage {
  if (!isRecord(raw) || !Array.isArray(raw.content)) {
    throw new ApiError('Backend returned an invalid schedule run history page.', 200, raw);
  }
  return {
    content: (raw.content as RawScheduleRun[]).map(toScheduleRun),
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

export class ApiScheduleRunRepository implements IScheduleRunRepository {
  async list(params: ScheduleRunHistoryParams = {}): Promise<ScheduleRunHistoryPage> {
    const query = new URLSearchParams();
    if (params.propertyId) query.set('propertyId', params.propertyId);
    if (params.scheduleId) query.set('scheduleId', params.scheduleId);
    if (params.status) query.set('status', params.status);
    if (params.from) query.set('from', params.from);
    if (params.to) query.set('to', params.to);
    const page = Math.max(0, params.page ?? 0);
    const limit = Math.min(Math.max(1, params.limit ?? 20), 100);
    query.set('page', String(page));
    query.set('limit', String(limit));
    const body = await apiFetch<unknown>(`/api/owner/schedule-runs?${query.toString()}`);
    return toPage(extractApiData<unknown>(body), page, limit);
  }

  async get(id: string): Promise<ScheduleRun> {
    const body = extractApiData<RawScheduleRun>(await apiFetch(`/api/owner/schedule-runs/${encodeURIComponent(id)}`));
    if (!body || body.id == null) throw new ApiError('Backend returned an invalid schedule run.', 200, body);
    return toScheduleRun(body);
  }
}
