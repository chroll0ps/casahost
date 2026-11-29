/** Owner-safe Automation contracts backed by the existing Rule APIs. */

export type AutomationTriggerType = 'TELEMETRY_THRESHOLD' | 'DEVICE_STATE_CHANGED';
export type AutomationComparisonOperator = 'GT' | 'GTE' | 'LT' | 'LTE' | 'EQ' | 'NEQ';
export type AutomationValueType = 'NUMBER' | 'BOOLEAN' | 'ENUM';
export type AutomationExecutionStatus = 'CLAIMED' | 'TRIGGERED' | 'SUCCESS' | 'FAILED' | 'SKIPPED';

export type RuleConditionNodeType = 'AND' | 'OR' | 'NOT' | 'PREDICATE';
export type RuleConditionSourceType = 'TELEMETRY' | 'DEVICE_STATE';

export interface RulePredicateConditionNode {
  type: 'PREDICATE';
  sourceType: RuleConditionSourceType;
  sourceDeviceId: number;
  field: string;
  operator: AutomationComparisonOperator;
  value: number | string | boolean;
}

export interface RuleGroupConditionNode {
  type: 'AND' | 'OR';
  children: RuleConditionNode[];
}

export interface RuleNotConditionNode {
  type: 'NOT';
  child: RuleConditionNode;
}

export type RuleConditionNode =
  | RulePredicateConditionNode
  | RuleGroupConditionNode
  | RuleNotConditionNode;

export interface AutomationSummaryDto {
  id: number;
  propertyId: number;
  propertyName?: string | null;
  sceneId?: number | null;
  sceneName?: string | null;
  sceneIconKey?: string | null;
  sourceDeviceId?: number | null;
  sourceDeviceKey?: string | null;
  sourceDeviceName?: string | null;
  name: string;
  description?: string | null;
  iconKey?: string | null;
  enabled: boolean;
  triggerType?: AutomationTriggerType | null;
  sourceField?: string | null;
  comparisonOperator?: AutomationComparisonOperator | null;
  comparisonValue?: unknown;
  resetValue?: unknown;
  valueType?: AutomationValueType | null;
  cooldownSeconds?: number;
  conditionTree?: RuleConditionNode | null;
  version?: number;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface AutomationDetailDto extends AutomationSummaryDto {
  conditionTree?: RuleConditionNode | null;
}

export interface AutomationExecutionDto {
  id: number;
  ruleId: number;
  ruleName?: string | null;
  ruleIconKey?: string | null;
  propertyId: number;
  propertyName?: string | null;
  triggerType?: AutomationTriggerType | null;
  triggeredAt?: string | null;
  status: AutomationExecutionStatus;
  sceneExecutionId?: number | null;
  failureCode?: string | null;
  failureMessage?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  triggerSequence?: number | null;
}

export interface AutomationExecutionPage {
  content: AutomationExecutionDto[];
  totalElements?: number;
  totalPages?: number;
  number?: number;
  size?: number;
  page?: {
    number: number;
    size: number;
    totalElements: number;
    totalPages: number;
  };
}

export interface UpdateAutomationRequest {
  propertyId: number;
  sceneId: number;
  sourceDeviceId: number;
  name: string;
  description?: string | null;
  iconKey?: string | null;
  enabled: boolean;
  triggerType: AutomationTriggerType;
  sourceField: string;
  comparisonOperator: AutomationComparisonOperator;
  comparisonValue: unknown;
  resetValue?: unknown;
  conditionTree?: RuleConditionNode | null;
  cooldownSeconds?: number;
  version: number;
}

/** The create contract mirrors the backend Rule create DTO exactly. */
export interface CreateAutomationRequest {
  propertyId: number;
  sceneId: number;
  sourceDeviceId: number;
  name: string;
  description?: string | null;
  iconKey?: string | null;
  enabled: boolean;
  triggerType: AutomationTriggerType;
  sourceField: string;
  comparisonOperator: AutomationComparisonOperator;
  comparisonValue: unknown;
  resetValue?: unknown;
  conditionTree?: RuleConditionNode | null;
  cooldownSeconds?: number;
}

export interface AutomationChangedEvent {
  ruleId: number;
  propertyId: number;
  name?: string | null;
  enabled?: boolean;
  version?: number;
  updatedAt?: string | null;
  archivedAt?: string | null;
}

export interface AutomationExecutionChangedEvent {
  ruleExecutionId: number;
  ruleId?: number | null;
  ruleName?: string | null;
  propertyId: number;
  triggerType?: AutomationTriggerType | null;
  status?: AutomationExecutionStatus | null;
  sceneExecutionId?: number | null;
  triggeredAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  updatedAt?: string | null;
}
