export type RuleTriggerType = 'TELEMETRY_THRESHOLD' | 'DEVICE_STATE_CHANGED';
export type RuleComparisonOperator = 'GT' | 'GTE' | 'LT' | 'LTE' | 'EQ' | 'NEQ';
export type RuleValueType = 'NUMBER' | 'BOOLEAN' | 'ENUM';
export type RuleExecutionStatus = 'CLAIMED' | 'TRIGGERED' | 'SUCCESS' | 'FAILED' | 'SKIPPED';

export type ConditionNodeType = 'AND' | 'OR' | 'NOT' | 'PREDICATE';
export type ConditionSourceType = 'TELEMETRY' | 'DEVICE_STATE';

export interface ConditionPredicate {
  type: 'PREDICATE';
  sourceType: ConditionSourceType;
  sourceDeviceId: number;
  field: string;
  operator: RuleComparisonOperator;
  value: unknown;
}

export interface ConditionGroup {
  type: 'AND' | 'OR';
  children: ConditionNode[];
}

export interface ConditionNot {
  type: 'NOT';
  child: ConditionNode;
}

export type ConditionNode = ConditionPredicate | ConditionGroup | ConditionNot;

export interface Rule {
  id: string;
  propertyId: string;
  propertyName: string;
  sceneId: string;
  sceneName: string;
  sceneIconKey?: string | null;
  sourceDeviceId: string;
  sourceDeviceKey?: string | null;
  sourceDeviceName?: string | null;
  name: string;
  description?: string | null;
  iconKey?: string | null;
  enabled: boolean;
  triggerType: RuleTriggerType;
  sourceField: string;
  comparisonOperator: RuleComparisonOperator;
  comparisonValue: unknown;
  resetValue?: unknown;
  valueType: RuleValueType;
  cooldownSeconds: number;
  version: number;
  createdAt?: string | null;
  updatedAt?: string | null;
  conditionTree?: ConditionNode | null;
}

export interface CreateRuleRequest {
  propertyId: number;
  sceneId: number;
  sourceDeviceId: number;
  name: string;
  description?: string;
  iconKey?: string;
  enabled: boolean;
  triggerType: RuleTriggerType;
  sourceField: string;
  comparisonOperator: RuleComparisonOperator;
  comparisonValue: unknown;
  resetValue?: unknown;
  cooldownSeconds?: number;
  conditionTree?: ConditionNode | null;
}

export interface UpdateRuleRequest extends CreateRuleRequest {
  version: number;
}

export interface RuleExecution {
  id: string;
  ruleId: string;
  ruleName?: string | null;
  ruleIconKey?: string | null;
  propertyId: string;
  propertyName?: string | null;
  triggerType?: RuleTriggerType | null;
  triggeredAt: string;
  triggerSnapshot?: Record<string, unknown> | null;
  status: RuleExecutionStatus;
  sceneExecutionId?: string | null;
  failureCode?: string | null;
  failureMessage?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  triggerSequence?: number | null;
  /** Safe condition evaluation details when supplied by the backend. */
  conditionResult?: 'TRUE' | 'FALSE' | 'UNKNOWN' | null;
}

export interface RuleExecutionHistoryPage {
  content: RuleExecution[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
  first: boolean;
  last: boolean;
  numberOfElements: number;
  empty: boolean;
}

export interface RuleFilters {
  propertyId?: string;
  enabled?: boolean;
  triggerType?: RuleTriggerType;
  sourceDeviceId?: string;
}

export interface RuleExecutionHistoryParams {
  propertyId?: string;
  ruleId?: string;
  status?: RuleExecutionStatus;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}
