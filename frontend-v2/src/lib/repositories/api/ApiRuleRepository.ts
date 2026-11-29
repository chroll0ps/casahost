import { ApiError, apiFetch, extractApiArray, extractApiData } from '@/lib/api/client';
import { ConditionNode, CreateRuleRequest, Rule, RuleComparisonOperator, RuleTriggerType, RuleValueType, UpdateRuleRequest } from '@/types/rule';
import { IRuleRepository } from '../interfaces';

type RawRule = {
  id: number | string;
  propertyId: number | string;
  propertyName?: string | null;
  sceneId: number | string;
  sceneName?: string | null;
  sceneIconKey?: string | null;
  sourceDeviceId: number | string;
  sourceDeviceKey?: string | null;
  sourceDeviceName?: string | null;
  name: string;
  description?: string | null;
  iconKey?: string | null;
  enabled?: boolean;
  triggerType: string;
  sourceField: string;
  comparisonOperator: string;
  comparisonValue?: unknown;
  resetValue?: unknown;
  valueType: string;
  cooldownSeconds?: number | string;
  version?: number | string;
  createdAt?: string | null;
  updatedAt?: string | null;
  conditionTree?: unknown;
};

const triggerTypes: RuleTriggerType[] = ['TELEMETRY_THRESHOLD', 'DEVICE_STATE_CHANGED'];
const operators: RuleComparisonOperator[] = ['GT', 'GTE', 'LT', 'LTE', 'EQ', 'NEQ'];
const valueTypes: RuleValueType[] = ['NUMBER', 'BOOLEAN', 'ENUM'];

const normalizeEnum = <T extends string>(value: string, allowed: T[], fallback: T): T => allowed.includes(value as T) ? value as T : fallback;

function toRule(raw: RawRule): Rule {
  // List responses intentionally omit the recursive tree for payload size. Preserve
  // that distinction so the directory can render a compact summary without
  // pretending that a rule has no conditions. Detail responses still normalize
  // explicit null/objects in the same way as before.
  const hasConditionTree = Object.prototype.hasOwnProperty.call(raw, 'conditionTree');
  const conditionTree = !hasConditionTree
    ? undefined
    : normalizeConditionTree(raw.conditionTree);
  return {
    id: String(raw.id),
    propertyId: String(raw.propertyId),
    propertyName: raw.propertyName ?? '',
    sceneId: String(raw.sceneId),
    sceneName: raw.sceneName ?? '',
    sceneIconKey: raw.sceneIconKey ?? null,
    sourceDeviceId: String(raw.sourceDeviceId),
    sourceDeviceKey: raw.sourceDeviceKey ?? null,
    sourceDeviceName: raw.sourceDeviceName ?? null,
    name: raw.name,
    description: raw.description ?? null,
    iconKey: raw.iconKey ?? null,
    enabled: raw.enabled !== false,
    triggerType: normalizeEnum(raw.triggerType, triggerTypes, 'TELEMETRY_THRESHOLD'),
    sourceField: raw.sourceField,
    comparisonOperator: normalizeEnum(raw.comparisonOperator, operators, 'GTE'),
    comparisonValue: raw.comparisonValue,
    resetValue: raw.resetValue ?? null,
    valueType: normalizeEnum(raw.valueType, valueTypes, 'NUMBER'),
    cooldownSeconds: Number(raw.cooldownSeconds ?? 0),
    version: Number(raw.version ?? 0),
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
    conditionTree,
  };
}

function normalizeConditionTree(value: unknown): ConditionNode | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as ConditionNode;
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as ConditionNode : null;
    } catch {
      return null;
    }
  }
  return null;
}

export class ApiRuleRepository implements IRuleRepository {
  async list(params: { propertyId?: string; enabled?: boolean; triggerType?: RuleTriggerType; sourceDeviceId?: string } = {}): Promise<Rule[]> {
    const query = new URLSearchParams();
    if (params.propertyId) query.set('propertyId', params.propertyId);
    if (params.enabled !== undefined) query.set('enabled', String(params.enabled));
    if (params.triggerType) query.set('triggerType', params.triggerType);
    if (params.sourceDeviceId) query.set('sourceDeviceId', params.sourceDeviceId);
    const suffix = query.toString();
    return extractApiArray<RawRule>(await apiFetch(`/api/owner/rules${suffix ? `?${suffix}` : ''}`)).map(toRule);
  }

  async get(id: string): Promise<Rule> {
    const body = extractApiData<RawRule>(await apiFetch(`/api/owner/rules/${encodeURIComponent(id)}`));
    if (!body || body.id == null) throw new ApiError('Backend returned an invalid Rule.', 200, body);
    return toRule(body);
  }

  async create(request: CreateRuleRequest): Promise<Rule> {
    const body = extractApiData<RawRule>(await apiFetch('/api/owner/rules', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request),
    }));
    if (!body || body.id == null) throw new ApiError('Backend returned an invalid Rule.', 201, body);
    return toRule(body);
  }

  async update(id: string, request: UpdateRuleRequest): Promise<Rule> {
    const body = extractApiData<RawRule>(await apiFetch(`/api/owner/rules/${encodeURIComponent(id)}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request),
    }));
    if (!body || body.id == null) throw new ApiError('Backend returned an invalid Rule.', 200, body);
    return toRule(body);
  }

  async archive(id: string): Promise<void> {
    await apiFetch(`/api/owner/rules/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }
}
