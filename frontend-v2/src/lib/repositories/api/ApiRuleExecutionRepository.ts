import { ApiError, apiFetch, extractApiData } from '@/lib/api/client';
import { RuleExecution, RuleExecutionHistoryPage, RuleExecutionHistoryParams, RuleExecutionStatus, RuleTriggerType } from '@/types/rule';
import { IRuleExecutionRepository } from '../interfaces';

type RawExecution = {
  id: number | string;
  ruleId: number | string;
  ruleName?: string | null;
  ruleIconKey?: string | null;
  propertyId: number | string;
  propertyName?: string | null;
  triggerType?: string | null;
  triggeredAt: string;
  triggerSnapshot?: unknown;
  status: string;
  sceneExecutionId?: number | string | null;
  failureCode?: string | null;
  failureMessage?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  triggerSequence?: number | string | null;
  conditionResult?: string | null;
};

const statuses: RuleExecutionStatus[] = ['CLAIMED', 'TRIGGERED', 'SUCCESS', 'FAILED', 'SKIPPED'];
const triggerTypes: RuleTriggerType[] = ['TELEMETRY_THRESHOLD', 'DEVICE_STATE_CHANGED'];
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function toExecution(raw: RawExecution): RuleExecution {
  return {
    id: String(raw.id),
    ruleId: String(raw.ruleId),
    ruleName: raw.ruleName ?? null,
    ruleIconKey: raw.ruleIconKey ?? null,
    propertyId: String(raw.propertyId),
    propertyName: raw.propertyName ?? null,
    triggerType: raw.triggerType && triggerTypes.includes(raw.triggerType as RuleTriggerType) ? raw.triggerType as RuleTriggerType : null,
    triggeredAt: raw.triggeredAt,
    triggerSnapshot: isRecord(raw.triggerSnapshot) ? raw.triggerSnapshot : null,
    status: statuses.includes(raw.status as RuleExecutionStatus) ? raw.status as RuleExecutionStatus : 'FAILED',
    sceneExecutionId: raw.sceneExecutionId == null ? null : String(raw.sceneExecutionId),
    failureCode: raw.failureCode ?? null,
    failureMessage: raw.failureMessage ?? null,
    startedAt: raw.startedAt ?? null,
    completedAt: raw.completedAt ?? null,
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
    triggerSequence: raw.triggerSequence == null ? null : Number(raw.triggerSequence),
    conditionResult: raw.conditionResult === 'TRUE' || raw.conditionResult === 'FALSE' || raw.conditionResult === 'UNKNOWN' ? raw.conditionResult : null,
  };
}

const toPage = (raw: unknown, page: number, limit: number): RuleExecutionHistoryPage => {
  if (!isRecord(raw) || !Array.isArray(raw.content)) throw new ApiError('Backend returned an invalid Rule execution history page.', 200, raw);
  return {
    content: (raw.content as RawExecution[]).map(toExecution),
    totalElements: Number(raw.totalElements ?? 0), totalPages: Number(raw.totalPages ?? 0),
    size: Number(raw.size ?? limit), number: Number(raw.number ?? page), first: Boolean(raw.first ?? page === 0),
    last: Boolean(raw.last ?? true), numberOfElements: Number(raw.numberOfElements ?? raw.content.length),
    empty: Boolean(raw.empty ?? raw.content.length === 0),
  };
};

export class ApiRuleExecutionRepository implements IRuleExecutionRepository {
  async list(params: RuleExecutionHistoryParams = {}): Promise<RuleExecutionHistoryPage> {
    const query = new URLSearchParams();
    if (params.propertyId) query.set('propertyId', params.propertyId);
    if (params.ruleId) query.set('ruleId', params.ruleId);
    if (params.status) query.set('status', params.status);
    if (params.from) query.set('from', params.from);
    if (params.to) query.set('to', params.to);
    const page = Math.max(0, params.page ?? 0);
    const limit = Math.min(Math.max(1, params.limit ?? 20), 100);
    query.set('page', String(page)); query.set('limit', String(limit));
    const body = extractApiData<unknown>(await apiFetch(`/api/owner/rule-executions?${query.toString()}`));
    return toPage(body, page, limit);
  }

  async get(id: string): Promise<RuleExecution> {
    const body = extractApiData<RawExecution>(await apiFetch(`/api/owner/rule-executions/${encodeURIComponent(id)}`));
    if (!body || body.id == null) throw new ApiError('Backend returned an invalid Rule execution.', 200, body);
    return toExecution(body);
  }
}
