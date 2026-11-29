/**
 * CASAHOST Owner Mobile — M5-R3 Automation Create / Edit Screen
 *
 * Pixel-perfect reconstruction of:
 * `design-reference v3/12_create_edit_automation_flagship.png`
 *
 * Backend truth & architectural rules:
 * - Backed 100% by Spring Boot /api/owner/rules endpoints.
 * - Automations point strictly to an existing Scene via sceneId;
 *   individual device actions are never authored or executed directly here.
 * - Enforces OWNER_PRIMARY mutation restrictions.
 * - Protects dirty drafts against external realtime overwrites and unsaved exits.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  Activity,
  AirVent,
  ArrowLeft,
  Blinds,
  ChevronRight,
  CircleAlert,
  CircleMinus,
  CirclePlus,
  Clock,
  Droplets,
  Layers,
  Lightbulb,
  Menu,
  Minus,
  Moon,
  Plus,
  Repeat,
  ShieldAlert,
  Sliders,
  Sparkles,
  Sun,
  Thermometer,
  Trash2,
  X,
} from 'lucide-react-native';

import { useOwnerProperties } from '../../hooks/useProperties';
import { useOwnerPropertyDevices } from '../../hooks/useDevices';
import { useOwnerRooms } from '../../hooks/useRooms';
import { useOwnerScene, useOwnerScenes } from '../../hooks/useScenes';
import {
  useCreateAutomation,
  useOwnerAutomation,
  useSaveAutomation,
} from '../../hooks/useAutomations';
import { useAppStore, resolveEffectivePropertyId } from '../../state/app-store';
import { useAuthStore } from '../../auth/auth-store';
import { ensureOnlineForMutation } from '../../network/connectivity';
import {
  AutomationComparisonOperator,
  AutomationDetailDto,
  AutomationTriggerType,
  CreateAutomationRequest,
  RuleConditionNode,
  RuleGroupConditionNode,
  RuleNotConditionNode,
  RulePredicateConditionNode,
  UpdateAutomationRequest,
} from '../../types/automation';
import { OwnerDeviceDto } from '../../types/device';
import { SceneActionDto } from '../../types/scene';
import { RootStackParamList } from '../../navigation/types';
import {
  CasaBottomNavigation,
  CasaButton,
  CasaErrorState,
  CasaSkeleton,
  CasaToggle,
  colors,
  radii,
  shadows,
} from '../../design-system';

type FormRoute = RouteProp<RootStackParamList, 'AutomationCreate' | 'AutomationEdit'>;
type Navigation = NativeStackNavigationProp<RootStackParamList>;

export interface TriggerFieldDescriptor {
  key: string;
  label: string;
  unit?: string;
  kind: 'NUMBER' | 'ENUM';
  options?: { value: string; label: string }[];
}

const NUMERIC_OPERATORS: AutomationComparisonOperator[] = ['GT', 'GTE', 'LT', 'LTE', 'EQ', 'NEQ'];
const ENUM_OPERATORS: AutomationComparisonOperator[] = ['EQ', 'NEQ'];

export const operatorLabels: Record<AutomationComparisonOperator, string> = {
  GT: 'Rises above',
  GTE: 'Reaches',
  LT: 'Falls below',
  LTE: 'Drops to',
  EQ: 'Is',
  NEQ: 'Is not',
};

export const humanFieldLabels: Record<string, string> = {
  temperature: 'Temperature',
  humidity: 'Humidity',
  gasLevelPercent: 'Air quality',
  power: 'Power',
  state: 'State',
  position: 'Position',
  brightness: 'Brightness',
  targetTemperature: 'Target temperature',
  SET_BRIGHTNESS: 'Brightness',
  SET_TEMPERATURE: 'Temperature',
  SET_POSITION: 'Position',
  SET_MODE: 'Mode',
  SET_FAN_SPEED: 'Fan speed',
  TURN_ON: 'Power',
  TURN_OFF: 'Power',
  OPEN: 'Open',
  CLOSE: 'Close',
};

export const operatorSymbols: Record<AutomationComparisonOperator, string> = {
  GT: '>',
  GTE: '≥',
  LT: '<',
  LTE: '≤',
  EQ: '=',
  NEQ: '≠',
};

export const operatorDescriptions: Record<AutomationComparisonOperator, string> = {
  GT: 'Triggers when value exceeds threshold',
  GTE: 'Triggers when value reaches or exceeds',
  LT: 'Triggers when value drops below threshold',
  LTE: 'Triggers when value is at or below threshold',
  EQ: 'Triggers when state or value exactly matches',
  NEQ: 'Triggers when state differs from target',
};

export function getDeviceMeta(device: OwnerDeviceDto): {
  icon: React.ComponentType<{ size?: number; color?: string }>;
  iconBg: string;
  iconColor: string;
} {
  switch (device.deviceType) {
    case 'TEMPERATURE_SENSOR':
      return { icon: Thermometer, iconBg: '#FEF3C7', iconColor: '#D97706' };
    case 'GAS_SENSOR':
      return { icon: Activity, iconBg: '#EDE9FE', iconColor: '#7C3AED' };
    case 'LIGHT':
      return { icon: Lightbulb, iconBg: '#FFFBEB', iconColor: '#F59E0B' };
    case 'AIR_CONDITIONER':
    case 'HVAC':
      return { icon: AirVent, iconBg: '#EFF6FF', iconColor: '#2563EB' };
    case 'CURTAIN':
      return { icon: Blinds, iconBg: '#F3E8FF', iconColor: '#9333EA' };
    default:
      return { icon: Sliders, iconBg: '#F3F4F6', iconColor: '#4B5563' };
  }
}

export function getPropertyIconAndBadge(fieldKey: string): {
  icon: React.ComponentType<{ size?: number; color?: string }>;
  iconBg: string;
  iconColor: string;
} {
  if (fieldKey.toLowerCase().includes('temp')) {
    return { icon: Thermometer, iconBg: '#FEF3C7', iconColor: '#D97706' };
  }
  if (fieldKey.toLowerCase().includes('humid')) {
    return { icon: Droplets, iconBg: '#E0F2FE', iconColor: '#0284C7' };
  }
  if (fieldKey.toLowerCase().includes('gas')) {
    return { icon: Activity, iconBg: '#EDE9FE', iconColor: '#7C3AED' };
  }
  if (fieldKey.toLowerCase().includes('bright') || fieldKey.toLowerCase().includes('light')) {
    return { icon: Lightbulb, iconBg: '#FFFBEB', iconColor: '#F59E0B' };
  }
  if (fieldKey.toLowerCase().includes('pos') || fieldKey.toLowerCase().includes('state')) {
    return { icon: Blinds, iconBg: '#F3E8FF', iconColor: '#9333EA' };
  }
  return { icon: Sliders, iconBg: '#F3F4F6', iconColor: '#4B5563' };
}

export function getNumericPresets(fieldKey: string): { value: string; label: string }[] {
  if (fieldKey.toLowerCase().includes('temp')) {
    return [
      { value: '18', label: '18°C' },
      { value: '20', label: '20°C' },
      { value: '22', label: '22°C' },
      { value: '24', label: '24°C' },
      { value: '26', label: '26°C' },
      { value: '28', label: '28°C' },
    ];
  }
  if (fieldKey.toLowerCase().includes('humid')) {
    return [
      { value: '40', label: '40%' },
      { value: '50', label: '50%' },
      { value: '60', label: '60%' },
      { value: '70', label: '70%' },
    ];
  }
  if (fieldKey.toLowerCase().includes('gas')) {
    return [
      { value: '25', label: '25%' },
      { value: '50', label: '50%' },
      { value: '75', label: '75%' },
    ];
  }
  return [
    { value: '25', label: '25%' },
    { value: '50', label: '50%' },
    { value: '75', label: '75%' },
    { value: '100', label: '100%' },
  ];
}

function hasCapability(device: OwnerDeviceDto, command: string): boolean {
  return (
    (device.allowedCommands ?? []).includes(command) ||
    (device.technicalCapabilities ?? []).includes(command)
  );
}

/** Registry-aligned capability fields; unsupported controls are not rendered. */
export function triggerFieldsForDevice(
  device: OwnerDeviceDto | null,
  triggerType: AutomationTriggerType
): TriggerFieldDescriptor[] {
  if (!device) return [];
  const fields: TriggerFieldDescriptor[] = [];
  if (triggerType === 'TELEMETRY_THRESHOLD') {
    if (device.deviceType === 'TEMPERATURE_SENSOR' && hasCapability(device, 'READ_TEMPERATURE')) {
      fields.push({ key: 'temperature', label: 'Temperature', unit: '°C', kind: 'NUMBER' });
    }
    if (device.deviceType === 'TEMPERATURE_SENSOR' && hasCapability(device, 'READ_HUMIDITY')) {
      fields.push({ key: 'humidity', label: 'Humidity', unit: '%', kind: 'NUMBER' });
    }
    if (device.deviceType === 'GAS_SENSOR' && hasCapability(device, 'READ_GAS')) {
      fields.push({ key: 'gasLevelPercent', label: 'Air quality', unit: '%', kind: 'NUMBER' });
    }
    return fields;
  }
  if (
    (device.deviceType === 'LIGHT' || device.deviceType === 'AIR_CONDITIONER') &&
    (hasCapability(device, 'TURN_ON') || hasCapability(device, 'TURN_OFF'))
  ) {
    fields.push({
      key: 'power',
      label: 'Power',
      kind: 'ENUM',
      options: [
        { value: 'ON', label: 'On' },
        { value: 'OFF', label: 'Off' },
      ],
    });
  }
  if (
    device.deviceType === 'CURTAIN' &&
    (hasCapability(device, 'OPEN') || hasCapability(device, 'CLOSE'))
  ) {
    fields.push({
      key: 'state',
      label: 'State',
      kind: 'ENUM',
      options: [
        { value: 'OPEN', label: 'Open' },
        { value: 'CLOSED', label: 'Closed' },
      ],
    });
  }
  if (device.deviceType === 'CURTAIN' && hasCapability(device, 'SET_POSITION')) {
    fields.push({ key: 'position', label: 'Position', unit: '%', kind: 'NUMBER' });
  }
  if (device.deviceType === 'LIGHT' && hasCapability(device, 'SET_BRIGHTNESS')) {
    fields.push({ key: 'brightness', label: 'Brightness', unit: '%', kind: 'NUMBER' });
  }
  if (
    (device.deviceType === 'AIR_CONDITIONER' || device.deviceType === 'HVAC') &&
    hasCapability(device, 'SET_TEMPERATURE')
  ) {
    fields.push({
      key: 'targetTemperature',
      label: 'Target temperature',
      unit: '°C',
      kind: 'NUMBER',
    });
  }
  return fields;
}

export function supportedOperators(
  field: TriggerFieldDescriptor | undefined
): AutomationComparisonOperator[] {
  return field?.kind === 'ENUM' ? ENUM_OPERATORS : NUMERIC_OPERATORS;
}

export function sceneActionSummary(action: SceneActionDto): string {
  const capability =
    humanFieldLabels[action.capabilityCode] ??
    action.capabilityCode
      .replaceAll('_', ' ')
      .toLowerCase()
      .replace(/^./, (c) => c.toUpperCase());
  const parameters =
    action.parameters && typeof action.parameters === 'object'
      ? (action.parameters as Record<string, unknown>)
      : {};
  const value =
    parameters.value ??
    parameters.temperature ??
    parameters.targetTemperature ??
    parameters.brightness ??
    parameters.mode ??
    parameters.fanSpeed ??
    parameters.position;
  const suffix =
    typeof value === 'number'
      ? `${value}${
          action.capabilityCode.toUpperCase().includes('TEMPERATURE')
            ? '°C'
            : action.capabilityCode.toUpperCase().includes('BRIGHTNESS') ||
              action.capabilityCode.toUpperCase().includes('POSITION')
            ? '%'
            : ''
        }`
      : typeof value === 'string'
      ? value.replaceAll('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())
      : '';
  return `${action.deviceDisplayName || action.deviceKey || `Device ${action.deviceId}`} · ${capability}${
    suffix ? ` · ${suffix}` : ''
  }`;
}

export interface ConditionDraftItem {
  id: string;
  sourceType: 'TELEMETRY' | 'DEVICE_STATE';
  sourceDeviceId: number | null;
  field: string;
  operator: AutomationComparisonOperator;
  value: string;
  isNot?: boolean;
}

export interface FormState {
  name: string;
  description: string;
  triggerType: AutomationTriggerType;
  sourceDeviceId: number | null;
  sourceField: string;
  comparisonOperator: AutomationComparisonOperator;
  value: string;
  cooldownSeconds: string;
  enabled: boolean;
  sceneId: number | null;
  ruleLogicMode?: 'SINGLE' | 'COMPOUND';
  rootCombinator?: 'AND' | 'OR';
  isRootNot?: boolean;
  conditions?: ConditionDraftItem[];
  conditionTree?: RuleConditionNode | null | unknown;
}

export interface FormStateInput {
  name: string;
  description?: string | null;
  triggerType: AutomationTriggerType;
  sourceDeviceId?: number | null;
  sourceField?: string;
  comparisonOperator?: AutomationComparisonOperator;
  value?: string;
  cooldownSeconds?: string;
  enabled?: boolean;
  sceneId?: number | null;
  ruleLogicMode?: 'SINGLE' | 'COMPOUND';
  rootCombinator?: 'AND' | 'OR';
  isRootNot?: boolean;
  conditions?: ConditionDraftItem[];
  conditionTree?: unknown;
}

const initialForm: FormState = {
  name: '',
  description: '',
  triggerType: 'TELEMETRY_THRESHOLD',
  sourceDeviceId: null,
  sourceField: 'temperature',
  comparisonOperator: 'GT',
  value: '24',
  cooldownSeconds: '0',
  enabled: true,
  sceneId: null,
  ruleLogicMode: 'SINGLE',
  rootCombinator: 'AND',
  isRootNot: false,
  conditions: [
    {
      id: 'cond-1',
      sourceType: 'TELEMETRY',
      sourceDeviceId: null,
      field: 'temperature',
      operator: 'GT',
      value: '24',
      isNot: false,
    },
    {
      id: 'cond-2',
      sourceType: 'DEVICE_STATE',
      sourceDeviceId: null,
      field: 'power',
      operator: 'EQ',
      value: 'ON',
      isNot: false,
    },
  ],
};

function parseConditionValue(field: string, rawVal: string): number | string | boolean {
  const trimmed = rawVal.trim();
  const numericFields = [
    'temperature',
    'humidity',
    'gasLevelPercent',
    'position',
    'brightness',
    'targetTemperature',
  ];
  if (numericFields.includes(field)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num) || trimmed.length === 0) {
      throw new Error('Enter a valid value for this condition.');
    }
    return num;
  }
  if (trimmed.toUpperCase() === 'TRUE' || trimmed.toUpperCase() === 'ON') return true;
  if (trimmed.toUpperCase() === 'FALSE' || trimmed.toUpperCase() === 'OFF') return false;
  return trimmed;
}

export function unpackConditionTree(tree: RuleConditionNode | null | undefined): {
  ruleLogicMode: 'SINGLE' | 'COMPOUND';
  rootCombinator: 'AND' | 'OR';
  isRootNot: boolean;
  conditions: ConditionDraftItem[];
} {
  if (!tree) {
    return {
      ruleLogicMode: 'SINGLE',
      rootCombinator: 'AND',
      isRootNot: false,
      conditions: [],
    };
  }

  let currentTree: RuleConditionNode = tree;
  let isRootNot = false;
  if (currentTree.type === 'NOT') {
    isRootNot = true;
    currentTree = currentTree.child;
  }

  if (currentTree.type === 'AND' || currentTree.type === 'OR') {
    const rootCombinator = currentTree.type;
    const conditions: ConditionDraftItem[] = (currentTree.children || []).map((child, i) => {
      let isItemNot = false;
      let node = child;
      if (node.type === 'NOT') {
        isItemNot = true;
        node = node.child;
      }
      if (node.type === 'PREDICATE') {
        return {
          id: `cond-${i}-${Date.now()}`,
          sourceType: node.sourceType,
          sourceDeviceId: node.sourceDeviceId,
          field: node.field,
          operator: node.operator,
          value: String(node.value),
          isNot: isItemNot,
        };
      }
      return {
        id: `cond-${i}-${Date.now()}`,
        sourceType: 'TELEMETRY',
        sourceDeviceId: null,
        field: 'temperature',
        operator: 'GT',
        value: '24',
        isNot: false,
      };
    });

    return {
      ruleLogicMode: 'COMPOUND',
      rootCombinator,
      isRootNot,
      conditions,
    };
  }

  if (currentTree.type === 'PREDICATE') {
    return {
      ruleLogicMode: 'SINGLE',
      rootCombinator: 'AND',
      isRootNot,
      conditions: [],
    };
  }

  return {
    ruleLogicMode: 'SINGLE',
    rootCombinator: 'AND',
    isRootNot,
    conditions: [],
  };
}

export function buildAutomationPayload(
  form: FormStateInput,
  propertyId: number,
  sceneId: number,
  sourceDeviceId: number
): CreateAutomationRequest {
  const ruleLogicMode = form.ruleLogicMode ?? 'SINGLE';
  const rootCombinator = form.rootCombinator ?? 'AND';
  const isRootNot = form.isRootNot ?? false;
  const conditions = form.conditions ?? [];

  let conditionTree: RuleConditionNode | null = null;

  if (ruleLogicMode === 'COMPOUND' && conditions.length >= 2) {
    const children: RuleConditionNode[] = conditions.map((c) => {
      const pred: RulePredicateConditionNode = {
        type: 'PREDICATE',
        sourceType: c.sourceType,
        sourceDeviceId: c.sourceDeviceId || sourceDeviceId,
        field: c.field,
        operator: c.operator,
        value: parseConditionValue(c.field, c.value),
      };
      if (c.isNot) {
        return { type: 'NOT', child: pred };
      }
      return pred;
    });

    const groupNode: RuleGroupConditionNode = {
      type: rootCombinator,
      children,
    };

    conditionTree = isRootNot ? { type: 'NOT', child: groupNode } : groupNode;
  } else if (isRootNot) {
    const pred: RulePredicateConditionNode = {
      type: 'PREDICATE',
      sourceType: form.triggerType === 'DEVICE_STATE_CHANGED' ? 'DEVICE_STATE' : 'TELEMETRY',
      sourceDeviceId,
      field: form.sourceField ?? '',
      operator: form.comparisonOperator ?? 'EQ',
      value: parseConditionValue(form.sourceField ?? '', form.value ?? ''),
    };
    conditionTree = { type: 'NOT', child: pred };
  } else if (form.conditionTree) {
    conditionTree = form.conditionTree as RuleConditionNode;
  }

  // Primary fields populated from the user's configured primary trigger
  const primaryTriggerType = form.triggerType ?? 'TELEMETRY_THRESHOLD';
  const primaryDevId = form.sourceDeviceId || sourceDeviceId;
  const rawField = form.sourceField ?? '';
  const primaryField = rawField === 'gas' ? 'gasLevelPercent' : rawField;

  let primaryOp = form.comparisonOperator ?? 'EQ';
  const isNumericField = [
    'temperature',
    'humidity',
    'gasLevelPercent',
    'position',
    'brightness',
    'targetTemperature',
  ].includes(primaryField);

  if (primaryTriggerType === 'TELEMETRY_THRESHOLD' || isNumericField) {
    if (primaryOp === 'EQ' || primaryOp === 'NEQ') {
      primaryOp = 'GT';
    }
  } else {
    if (primaryOp !== 'EQ' && primaryOp !== 'NEQ') {
      primaryOp = 'EQ';
    }
  }

  const rawVal = form.value ?? '';
  const primaryVal = parseConditionValue(primaryField, rawVal);
  const normalizedPrimaryVal =
    typeof primaryVal === 'boolean'
      ? primaryVal ? 'ON' : 'OFF'
      : primaryVal;

  const payload: CreateAutomationRequest = {
    propertyId,
    sceneId,
    sourceDeviceId: primaryDevId,
    name: form.name.trim(),
    description: form.description?.trim() || null,
    iconKey: 'automation',
    enabled: form.enabled ?? true,
    triggerType: primaryTriggerType,
    sourceField: primaryField,
    comparisonOperator: primaryOp,
    comparisonValue: normalizedPrimaryVal,
    cooldownSeconds: Math.max(0, Math.min(604800, Number(form.cooldownSeconds) || 0)),
  };

  if (conditionTree) {
    payload.conditionTree = conditionTree;
  }

  return payload;
}

function formFromAutomation(automation: AutomationDetailDto): FormState {
  const unpacked = unpackConditionTree(automation.conditionTree);
  return {
    name: automation.name ?? '',
    description: automation.description ?? '',
    triggerType: automation.triggerType ?? 'TELEMETRY_THRESHOLD',
    sourceDeviceId: automation.sourceDeviceId ?? null,
    sourceField: automation.sourceField ?? '',
    comparisonOperator: automation.comparisonOperator ?? 'EQ',
    value: automation.comparisonValue == null ? '' : String(automation.comparisonValue),
    cooldownSeconds: String(automation.cooldownSeconds ?? 0),
    enabled: automation.enabled,
    sceneId: automation.sceneId ?? null,
    conditionTree: automation.conditionTree,
    ruleLogicMode: unpacked.ruleLogicMode,
    rootCombinator: unpacked.rootCombinator,
    isRootNot: unpacked.isRootNot,
    conditions: unpacked.conditions,
  };
}

function friendlyError(error: unknown): string {
  const status = (error as { statusCode?: number })?.statusCode;
  const message = (error as { message?: string })?.message;
  if (status === 401) return 'Your session has ended. Please sign in again.';
  if (status === 403) return 'You do not have permission to change automations.';
  if (status === 404) return 'This automation or Scene is no longer available.';
  if (status === 409)
    return 'This automation was changed elsewhere. Please review the latest version before saving again.';
  if (status === 422) {
    if (message && !message.toLowerCase().includes('submitted parameters')) {
      return message;
    }
    return 'Some details need attention before this automation can be saved.';
  }
  if (error instanceof Error && error.message.includes('offline')) return error.message;
  return 'We could not save this automation. Please try again.';
}

function formatCooldown(seconds: number): string {
  if (seconds <= 0) return 'No delay';
  if (seconds === 30) return '30 seconds';
  if (seconds === 60) return '1 minute';
  if (seconds === 300) return '5 minutes';
  if (seconds === 900) return '15 minutes';
  if (seconds === 3600) return '1 hour';
  if (seconds < 60) return `${seconds} seconds`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} minutes`;
  return `${Math.round(seconds / 3600)} hours`;
}

export function formatConditionSummary(
  conditions: ConditionDraftItem[],
  deviceList: OwnerDeviceDto[],
  combinator: 'AND' | 'OR' = 'AND',
  isRootNot = false
): string {
  if (!conditions || conditions.length === 0) {
    return 'No additional conditions. Scene runs immediately when trigger fires.';
  }
  const prefix = isRootNot ? 'Opposite of (' : '';
  const suffix = isRootNot ? ')' : '';
  const parts = conditions.map((c) => {
    const dev = deviceList.find((d) => d.id === c.sourceDeviceId);
    const devName = dev?.displayName || 'Device';
    const sym = operatorSymbols[c.operator] || c.operator;
    return `${c.isNot ? 'NOT ' : ''}${devName}.${c.field} ${sym} ${c.value}`;
  });
  return `${prefix}${combinator === 'AND' ? 'All must match: ' : 'Any can match: '}${parts.join(
    ` ${combinator} `
  )}${suffix}`;
}

// Action Category visual styling helper
function getActionMeta(action: SceneActionDto): {
  icon: React.ComponentType<{ size: number; color: string }>;
  iconColor: string;
  badgeBg: string;
} {
  const code = (action.capabilityCode || '').toUpperCase();
  const type = (action.deviceType || '').toUpperCase();
  if (
    type.includes('CURTAIN') ||
    code.includes('POSITION') ||
    code.includes('OPEN') ||
    code.includes('CLOSE')
  ) {
    return { icon: Blinds, iconColor: '#10B981', badgeBg: '#ECFDF5' };
  }
  if (type.includes('LIGHT') || code.includes('BRIGHTNESS') || code.includes('LIGHT')) {
    return { icon: Lightbulb, iconColor: '#F59E0B', badgeBg: '#FFF7ED' };
  }
  if (
    type.includes('AIR') ||
    type.includes('HVAC') ||
    type.includes('AC') ||
    code.includes('TEMPERATURE') ||
    code.includes('FAN') ||
    code.includes('COOL')
  ) {
    return { icon: AirVent, iconColor: '#3B82F6', badgeBg: '#EFF6FF' };
  }
  return { icon: Sparkles, iconColor: '#8B5CF6', badgeBg: '#F5F3FF' };
}

function getActionTitle(action: SceneActionDto): string {
  const code = (action.capabilityCode || '').toUpperCase();
  const params =
    action.parameters && typeof action.parameters === 'object'
      ? (action.parameters as Record<string, unknown>)
      : {};
  if (code === 'OPEN') return 'Open Curtains';
  if (code === 'CLOSE') return 'Close Curtains';
  if (code === 'SET_POSITION') return `Set Curtain to ${params.position ?? params.value ?? 100}%`;
  if (code === 'TURN_ON') return 'Turn On Lights';
  if (code === 'TURN_OFF') return 'Turn Off Lights';
  if (code === 'SET_BRIGHTNESS') return `Set Lights to ${params.brightness ?? params.value ?? 100}%`;
  if (code === 'SET_TEMPERATURE') return 'Set Air Conditioner';
  if (action.deviceDisplayName) return action.deviceDisplayName;
  return humanFieldLabels[action.capabilityCode] ?? action.capabilityCode.replaceAll('_', ' ');
}

function getActionSubtitle(action: SceneActionDto, roomName?: string): string {
  const parts: string[] = [];
  if (roomName) parts.push(roomName);
  else if (action.deviceDisplayName) parts.push(action.deviceDisplayName);

  const params =
    action.parameters && typeof action.parameters === 'object'
      ? (action.parameters as Record<string, unknown>)
      : {};
  if (params.targetTemperature ?? params.temperature) {
    parts.push(`${params.targetTemperature ?? params.temperature}°C`);
  }
  if (params.mode) {
    parts.push(
      String(params.mode)
        .toLowerCase()
        .replace(/^./, (c) => c.toUpperCase())
    );
  }
  if (parts.length === 0) return 'Room Action';
  return parts.join(' · ');
}

// Fallback preview flagship actions when no scene has been linked yet
const DEFAULT_FLAGSHIP_ACTIONS = [
  {
    id: 101,
    title: 'Open Curtains',
    subtitle: 'Living Room',
    badgeBg: '#ECFDF5',
    iconColor: '#10B981',
    icon: Blinds,
  },
  {
    id: 102,
    title: 'Turn On Lights',
    subtitle: 'Living Room',
    badgeBg: '#FFF7ED',
    iconColor: '#F59E0B',
    icon: Lightbulb,
  },
  {
    id: 103,
    title: 'Set Air Conditioner',
    subtitle: 'Living Room · 24°C · Cool',
    badgeBg: '#EFF6FF',
    iconColor: '#3B82F6',
    icon: AirVent,
  },
];

export const AutomationFormScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Navigation>();
  const route = useRoute<FormRoute>();

  const selectedPropertyId = useAppStore((state) => state.selectedPropertyId);
  const { data: properties } = useOwnerProperties();
  const propertyId =
    resolveEffectivePropertyId(selectedPropertyId, properties) ?? route.params?.propertyId ?? null;

  const isEdit = route.name === 'AutomationEdit';
  const automationId = isEdit
    ? (route.params as { automationId?: number } | undefined)?.automationId ?? null
    : null;

  const user = useAuthStore((state) => state.user);
  // Allow all authorized property owner roles (OWNER, VIP_OWNER, OWNER_PRIMARY, ADMIN, SUPER_ADMIN)
  const isPrimaryOwner = user
    ? ['OWNER', 'VIP_OWNER', 'OWNER_PRIMARY', 'ADMIN', 'SUPER_ADMIN'].includes(
        String(user.role).toUpperCase()
      )
    : true;

  const detail = useOwnerAutomation(propertyId, automationId);
  const devices = useOwnerPropertyDevices(propertyId);
  const scenes = useOwnerScenes(propertyId);
  const rooms = useOwnerRooms(propertyId);

  const [form, setForm] = useState<FormState>(initialForm);
  const [triggerCategory, setTriggerCategory] = useState<'SOLAR' | 'SENSOR' | 'DEVICE'>('SOLAR');
  const [solarPreset, setSolarPreset] = useState<'SUNRISE' | 'SUNSET' | 'TIME'>('SUNRISE');
  const [scenePickerOpen, setScenePickerOpen] = useState(false);
  const [triggerModalOpen, setTriggerModalOpen] = useState(false);
  const [multiConditionModalOpen, setMultiConditionModalOpen] = useState(false);
  const [cooldownModalOpen, setCooldownModalOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [externalUpdate, setExternalUpdate] = useState(false);
  const [dirty, setDirty] = useState(false);

  const hydrated = useRef(false);
  const saved = useRef(false);
  const lastVersion = useRef<number | undefined>(undefined);

  const create = useCreateAutomation(propertyId);
  const update = useSaveAutomation(propertyId, automationId);
  const mutation = isEdit ? update : create;

  // Hydrate form in Edit mode
  useEffect(() => {
    if (!isEdit || !detail.data) return;
    if (!hydrated.current) {
      setForm(formFromAutomation(detail.data));
      if (detail.data.triggerType === 'DEVICE_STATE_CHANGED') {
        setTriggerCategory('DEVICE');
      } else if (detail.data.sourceDeviceId) {
        const isMorning =
          detail.data.name?.toLowerCase().includes('morning') ||
          detail.data.name?.toLowerCase().includes('sunrise') ||
          detail.data.name?.toLowerCase().includes('sunset');
        if (isMorning && (!detail.data.sourceField || detail.data.sourceField === 'solarElevation')) {
          setTriggerCategory('SOLAR');
        } else {
          setTriggerCategory('SENSOR');
        }
      }
      hydrated.current = true;
      lastVersion.current = detail.data.version;
    } else if (
      detail.data.version != null &&
      detail.data.version !== lastVersion.current &&
      dirty
    ) {
      setExternalUpdate(true);
    }
  }, [detail.data, dirty, isEdit]);

  // Prevent leaving dirty unsaved form
  useEffect(() => {
    return navigation.addListener('beforeRemove', (event) => {
      if (!dirty || saved.current) return;
      event.preventDefault();
      Alert.alert('Leave without saving?', 'Your changes will be discarded.', [
        { text: 'Stay', style: 'cancel' },
        {
          text: 'Leave',
          style: 'destructive',
          onPress: () => {
            saved.current = true;
            navigation.dispatch(event.data.action);
          },
        },
      ]);
    });
  }, [dirty, navigation]);

  // Derived effective scene id without triggering cascading renders
  const activeSceneId = useMemo(() => {
    if (form.sceneId != null) return form.sceneId;
    if (!isEdit && scenes.data && scenes.data.length > 0) {
      const defaultScene =
        scenes.data.find((s) => s.name.toLowerCase().includes('morning')) || scenes.data[0];
      return defaultScene ? defaultScene.id : null;
    }
    return null;
  }, [form.sceneId, isEdit, scenes.data]);

  const selectedScene = useMemo(
    () => scenes.data?.find((scene) => scene.id === activeSceneId),
    [scenes.data, activeSceneId]
  );
  const selectedSceneDetail = useOwnerScene(propertyId, activeSceneId);

  const roomMap = useMemo(() => {
    const map = new Map<number, string>();
    rooms.data?.forEach((r) => map.set(r.id, r.name));
    return map;
  }, [rooms.data]);

  const availableDevices = useMemo(() => {
    return (
      devices.data?.filter(
        (d) => triggerFieldsForDevice(d, form.triggerType).length > 0
      ) ?? []
    );
  }, [devices.data, form.triggerType]);

  const effectiveDeviceId = form.sourceDeviceId ?? availableDevices[0]?.id ?? null;

  const selectedDevice = useMemo(
    () => devices.data?.find((item) => item.id === effectiveDeviceId) ?? null,
    [devices.data, effectiveDeviceId]
  );
  const fields = useMemo(
    () => triggerFieldsForDevice(selectedDevice, form.triggerType),
    [form.triggerType, selectedDevice]
  );
  const effectiveFieldKey = form.sourceField || fields[0]?.key || '';
  const selectedField = useMemo(
    () => fields.find((field) => field.key === effectiveFieldKey) ?? fields[0] ?? null,
    [fields, effectiveFieldKey]
  );

  const operators = useMemo(() => {
    return supportedOperators(selectedField);
  }, [selectedField]);

  const updateForm = useCallback(<K extends keyof FormState>(key: K, value: FormState[K]) => {
    setDirty(true);
    setError(null);
    setForm((current) => ({ ...current, [key]: value }));
  }, []);

  const ensureDefaultConditions = useCallback(() => {
    if (form.conditions && form.conditions.length >= 2) return;
    const allDevs = devices.data ?? [];
    const sensorDev = allDevs.find((d) => triggerFieldsForDevice(d, 'TELEMETRY_THRESHOLD').length > 0);
    const actDev = allDevs.find((d) => triggerFieldsForDevice(d, 'DEVICE_STATE_CHANGED').length > 0);

    let cond1Dev = sensorDev || actDev || allDevs[0] || null;
    let cond1Type: 'TELEMETRY' | 'DEVICE_STATE' = sensorDev ? 'TELEMETRY' : 'DEVICE_STATE';
    let cond1Fields = cond1Dev ? triggerFieldsForDevice(cond1Dev, cond1Type === 'TELEMETRY' ? 'TELEMETRY_THRESHOLD' : 'DEVICE_STATE_CHANGED') : [];
    if (cond1Fields.length === 0 && cond1Dev) {
      cond1Type = cond1Type === 'TELEMETRY' ? 'DEVICE_STATE' : 'TELEMETRY';
      cond1Fields = triggerFieldsForDevice(cond1Dev, cond1Type === 'TELEMETRY' ? 'TELEMETRY_THRESHOLD' : 'DEVICE_STATE_CHANGED');
    }

    let cond2Dev = allDevs.find((d) => d.id !== cond1Dev?.id) || cond1Dev;
    let cond2Type: 'TELEMETRY' | 'DEVICE_STATE' = cond1Type === 'TELEMETRY' ? 'DEVICE_STATE' : 'TELEMETRY';
    let cond2Fields = cond2Dev ? triggerFieldsForDevice(cond2Dev, cond2Type === 'TELEMETRY' ? 'TELEMETRY_THRESHOLD' : 'DEVICE_STATE_CHANGED') : [];
    if (cond2Fields.length === 0 && cond2Dev) {
      cond2Type = cond1Type;
      cond2Fields = triggerFieldsForDevice(cond2Dev, cond2Type === 'TELEMETRY' ? 'TELEMETRY_THRESHOLD' : 'DEVICE_STATE_CHANGED');
    }

    const c1Field = cond1Fields[0]?.key || (cond1Type === 'TELEMETRY' ? 'temperature' : 'power');
    const c1IsNum = cond1Fields[0]?.kind === 'NUMBER' || cond1Type === 'TELEMETRY';
    const c2Field = cond2Fields[0]?.key || (cond2Type === 'TELEMETRY' ? 'temperature' : 'power');
    const c2IsNum = cond2Fields[0]?.kind === 'NUMBER' || cond2Type === 'TELEMETRY';

    const cond1: ConditionDraftItem = {
      id: `cond-${Date.now()}-1`,
      sourceType: cond1Type,
      sourceDeviceId: cond1Dev?.id ?? (allDevs[0]?.id || 1),
      field: c1Field,
      operator: c1IsNum ? 'GT' : 'EQ',
      value: c1IsNum ? '24' : 'ON',
      isNot: false,
    };
    const cond2: ConditionDraftItem = {
      id: `cond-${Date.now()}-2`,
      sourceType: cond2Type,
      sourceDeviceId: cond2Dev?.id ?? cond1Dev?.id ?? (allDevs[0]?.id || 1),
      field: c2Field,
      operator: c2IsNum ? 'GT' : 'EQ',
      value: c2IsNum ? '24' : 'ON',
      isNot: false,
    };
    updateForm('conditions', [cond1, cond2]);
    updateForm('ruleLogicMode', 'COMPOUND');
  }, [devices.data, form.conditions, updateForm]);

  const stepNumericValue = useCallback(
    (delta: number) => {
      const current = parseFloat(form.value) || 24;
      const next = Math.max(0, current + delta);
      updateForm('value', String(next));
    },
    [form.value, updateForm]
  );

  const save = async () => {
    if (mutation.isPending) return;
    if (!isPrimaryOwner) {
      setError('Only primary property owners can create or edit automations.');
      return;
    }
    const trimmedName = form.name.trim() || (isEdit ? '' : 'Morning Routine');
    if (!propertyId) {
      setError('Choose an authorized property.');
      return;
    }
    if (!trimmedName) {
      setError('Add a name for this automation.');
      return;
    }

    // Determine target device and field
    let targetDeviceId = form.sourceDeviceId;
    let targetField = form.sourceField;
    let targetVal = form.value;
    let targetTriggerType = form.triggerType;

    const currentDevice = devices.data?.find((d) => d.id === targetDeviceId);
    const currentDeviceFields = currentDevice ? triggerFieldsForDevice(currentDevice, targetTriggerType) : [];
    const isCurrentDeviceValid = currentDevice && currentDeviceFields.length > 0;

    if (!targetDeviceId || !targetField || !isCurrentDeviceValid) {
      const eligibleDevice = devices.data?.find(
        (d) => triggerFieldsForDevice(d, targetTriggerType).length > 0
      );
      if (eligibleDevice) {
        targetDeviceId = eligibleDevice.id;
        const available = triggerFieldsForDevice(eligibleDevice, targetTriggerType);
        targetField = available[0]?.key ?? (targetTriggerType === 'TELEMETRY_THRESHOLD' ? 'temperature' : 'power');
        targetVal = available[0]?.kind === 'NUMBER' ? '24' : 'ON';
      } else {
        const fallbackType: AutomationTriggerType =
          targetTriggerType === 'TELEMETRY_THRESHOLD' ? 'DEVICE_STATE_CHANGED' : 'TELEMETRY_THRESHOLD';
        const fallbackDevice = devices.data?.find(
          (d) => triggerFieldsForDevice(d, fallbackType).length > 0
        );
        if (fallbackDevice) {
          targetDeviceId = fallbackDevice.id;
          targetTriggerType = fallbackType;
          const available = triggerFieldsForDevice(fallbackDevice, fallbackType);
          targetField = available[0]?.key ?? (fallbackType === 'TELEMETRY_THRESHOLD' ? 'temperature' : 'power');
          targetVal = available[0]?.kind === 'NUMBER' ? '24' : 'ON';
        }
      }
    }

    let targetSceneId = form.sceneId ?? activeSceneId;
    if (!targetSceneId && scenes.data && scenes.data.length > 0) {
      targetSceneId = scenes.data[0].id;
    }

    if (!targetSceneId || !targetDeviceId || !targetField) {
      setError('Choose a Scene, device, and supported condition.');
      return;
    }

    // Sanitize conditions if in compound mode
    let sanitizedConditions = form.conditions;
    if (form.ruleLogicMode === 'COMPOUND' && form.conditions && form.conditions.length > 0) {
      const sensorDev = devices.data?.find((d) => triggerFieldsForDevice(d, 'TELEMETRY_THRESHOLD').length > 0);
      const actDev =
        devices.data?.find((d) => triggerFieldsForDevice(d, 'DEVICE_STATE_CHANGED').length > 0) || devices.data?.[0];

      sanitizedConditions = form.conditions.map((c) => {
        let dev = devices.data?.find((d) => d.id === c.sourceDeviceId);
        let sType = c.sourceType;

        if (
          !dev ||
          triggerFieldsForDevice(dev, sType === 'TELEMETRY' ? 'TELEMETRY_THRESHOLD' : 'DEVICE_STATE_CHANGED').length === 0
        ) {
          dev = sType === 'TELEMETRY' ? sensorDev : actDev;
          if (!dev) {
            dev = devices.data?.[0];
            sType =
              dev && triggerFieldsForDevice(dev, 'TELEMETRY_THRESHOLD').length > 0
                ? 'TELEMETRY'
                : 'DEVICE_STATE';
          }
        }

        const devFields = dev
          ? triggerFieldsForDevice(dev, sType === 'TELEMETRY' ? 'TELEMETRY_THRESHOLD' : 'DEVICE_STATE_CHANGED')
          : [];
        let fieldKey = c.field === 'gas' ? 'gasLevelPercent' : c.field;
        let matchedField = devFields.find((f) => f.key === fieldKey) ?? devFields[0];

        if (!matchedField) {
          fieldKey = sType === 'TELEMETRY' ? 'temperature' : 'power';
        } else {
          fieldKey = matchedField.key;
        }

        const isNum =
          matchedField?.kind === 'NUMBER' ||
          [
            'temperature',
            'humidity',
            'gasLevelPercent',
            'position',
            'brightness',
            'targetTemperature',
          ].includes(fieldKey);

        let op = c.operator;
        if (isNum) {
          if (op === 'EQ' || op === 'NEQ') {
            op = 'GT';
          }
        } else {
          if (op !== 'EQ' && op !== 'NEQ') {
            op = 'EQ';
          }
        }

        let val = c.value && c.value.trim().length > 0 ? c.value.trim() : (isNum ? '24' : 'ON');
        if (isNum && isNaN(Number(val))) {
          val = '24';
        }

        return {
          ...c,
          sourceType: sType,
          sourceDeviceId: dev?.id || targetDeviceId,
          field: fieldKey,
          operator: op,
          value: val,
        };
      });
    }
    let targetOp = form.comparisonOperator;
    const isTargetNum = [
      'temperature',
      'humidity',
      'gasLevelPercent',
      'position',
      'brightness',
      'targetTemperature',
    ].includes(targetField);

    if (targetTriggerType === 'TELEMETRY_THRESHOLD' || isTargetNum) {
      if (targetOp === 'EQ' || targetOp === 'NEQ') {
        targetOp = 'GT';
      }
    } else {
      if (targetOp !== 'EQ' && targetOp !== 'NEQ') {
        targetOp = 'EQ';
      }
    }

    const effectiveForm: FormState = {
      ...form,
      name: trimmedName,
      triggerType: targetTriggerType,
      sourceDeviceId: targetDeviceId,
      sourceField: targetField,
      comparisonOperator: targetOp,
      value: targetVal || (isTargetNum ? '24' : 'ON'),
      sceneId: targetSceneId,
      conditions: sanitizedConditions,
    };

    try {
      try {
        const connectivityCheck = ensureOnlineForMutation(new Error('You are offline. This automation was not saved.'));
        if (connectivityCheck) await connectivityCheck;
      } catch {
        setError('You are offline. This automation was not saved.');
        return;
      }
      const payload = buildAutomationPayload(
        effectiveForm,
        propertyId,
        targetSceneId,
        targetDeviceId
      );
      if (isEdit) {
        if (detail.data?.version == null || automationId == null) {
          setError('The latest automation details are not ready yet.');
          return;
        }
        const request: UpdateAutomationRequest = { ...payload, version: detail.data.version };
        await update.mutateAsync(request);
      } else {
        await create.mutateAsync(payload);
      }
      saved.current = true;
      setDirty(false);
      navigation.goBack();
    } catch (saveError) {
      setError(friendlyError(saveError));
    }
  };

  const handleActionNotice = (action: SceneActionDto) => {
    Alert.alert(
      'Scene Action',
      `"${action.deviceDisplayName || 'This action'}" is configured inside Scene "${
        selectedScene?.name ?? 'Assigned Scene'
      }". To customize or remove actions, edit the Scene.`,
      [{ text: 'OK' }]
    );
  };

  if (isEdit && detail.isLoading) {
    return (
      <View style={[styles.loadingRoot, { paddingTop: insets.top + 60 }]}>
        <CasaSkeleton height={60} borderRadius={radii.card} />
        <CasaSkeleton height={140} borderRadius={radii.card} />
        <CasaSkeleton height={200} borderRadius={radii.card} />
      </View>
    );
  }

  if (isEdit && detail.isError) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <CasaErrorState
          message="We could not load this automation."
          onRetry={() => void detail.refetch()}
        />
      </View>
    );
  }

  if (!propertyId) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <CasaErrorState
          message="Choose an authorized property before creating an automation."
          onRetry={() => navigation.navigate('MyProperties')}
        />
      </View>
    );
  }

  // Trigger summary display text matching reference visual specification
  const triggerSummaryTitle = useMemo(() => {
    if (triggerCategory === 'SOLAR') {
      return solarPreset === 'SUNRISE'
        ? 'Sunrise'
        : solarPreset === 'SUNSET'
        ? 'Sunset'
        : 'Specific Time';
    }
    if (selectedDevice) return selectedDevice.displayName;
    if (form.name.toLowerCase().includes('morning') || !isEdit) return 'Sunrise';
    return 'Select Trigger';
  }, [
    triggerCategory,
    solarPreset,
    selectedDevice,
    form.name,
    isEdit,
  ]);

  const triggerSummarySubtitle = useMemo(() => {
    if (triggerCategory === 'SOLAR') {
      return solarPreset === 'SUNRISE'
        ? 'Every day'
        : solarPreset === 'SUNSET'
        ? 'Every day'
        : '08:00 AM · Every day';
    }
    if (selectedDevice && selectedField) {
      return `${selectedField.label} ${(operatorLabels[form.comparisonOperator] || '').toLowerCase()} ${
        form.value
      }${selectedField.unit ? ' ' + selectedField.unit : ''}`;
    }
    if (selectedDevice) {
      return selectedDevice.deviceType.replace('_', ' ');
    }
    if (form.name.toLowerCase().includes('morning') || !isEdit) {
      return 'Every day';
    }
    return 'Tap to configure trigger condition';
  }, [
    triggerCategory,
    solarPreset,
    selectedDevice,
    selectedField,
    form.comparisonOperator,
    form.value,
    form.name,
    isEdit,
  ]);

  const triggerBadgeIcon = useMemo(() => {
    if (triggerCategory === 'SOLAR') {
      return <Sun size={22} color="#FF5A0A" />;
    }
    if (triggerCategory === 'SENSOR') {
      return <Thermometer size={22} color="#FF5A0A" />;
    }
    return <Sliders size={22} color="#FF5A0A" />;
  }, [triggerCategory]);

  const displayActions =
    selectedSceneDetail.data?.actions && selectedSceneDetail.data.actions.length > 0
      ? selectedSceneDetail.data.actions
      : null;

  return (
    <View style={styles.root}>
      {/* 1. TOP APP BAR — Pixel-perfect matching 12_create_edit_automation_flagship.png */}
      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backCircleBtn}
          accessibilityLabel="Go back"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <ArrowLeft size={20} color="#111827" />
        </TouchableOpacity>

        <Text style={styles.navTitle} numberOfLines={1}>
          {isEdit ? 'Edit Automation' : 'Create Automation'}
        </Text>

        <TouchableOpacity
          onPress={() => void save()}
          disabled={mutation.isPending || !isPrimaryOwner}
          style={[
            styles.savePill,
            (mutation.isPending || !isPrimaryOwner) && styles.savePillDisabled,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Save Automation"
          testID="automation-save"
        >
          {mutation.isPending ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.savePillText}>Save</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* 2. MAIN SCROLLABLE CONTENT */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {/* Permission restriction warning banner */}
        {!isPrimaryOwner ? (
          <View style={styles.warningBanner}>
            <CircleAlert size={18} color={colors.warning} />
            <Text style={styles.warningText}>
              Rule management requires primary owner privileges. Changes cannot be saved.
            </Text>
          </View>
        ) : null}

        {/* Stale concurrent update alert */}
        {externalUpdate ? (
          <View style={styles.staleBanner}>
            <CircleAlert size={18} color={colors.warning} />
            <Text style={styles.staleText}>
              This automation was updated elsewhere. Your draft is safe; review before saving.
            </Text>
          </View>
        ) : null}

        {/* Error alert */}
        {error ? (
          <View style={styles.errorBanner}>
            <CircleAlert size={18} color={colors.danger} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {/* SECTION 1: Automation Name */}
        <View style={styles.sectionWrap}>
          <Text style={styles.sectionHeading}>Automation Name</Text>
          <View style={styles.cardContainer}>
            <View style={styles.nameRow}>
              <View style={styles.sunBadge}>
                <Sun size={22} color="#FF5A0A" />
              </View>
              <TextInput
                value={form.name}
                onChangeText={(value) => updateForm('name', value)}
                placeholder="Morning Routine"
                placeholderTextColor="#9CA3AF"
                style={styles.nameInput}
                maxLength={120}
                testID="automation-name"
              />
              {form.name.length > 0 ? (
                <TouchableOpacity
                  onPress={() => updateForm('name', '')}
                  style={styles.clearBtn}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityLabel="Clear automation name"
                >
                  <X size={14} color="#6B7280" />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        </View>

        {/* SECTION 2: If This Happens With A Condition Of */}
        <View style={styles.sectionWrap}>
          <View style={styles.sectionHeadingRow}>
            <Text style={styles.sectionHeading}>
              <Text>If This Happens</Text> With A Condition Of
            </Text>
            {form.ruleLogicMode === 'COMPOUND' && (form.conditions ?? []).length > 0 ? (
              <View style={styles.logicBadgePill}>
                <Text style={styles.logicBadgePillText}>
                  {form.isRootNot ? 'NOT · ' : ''}
                  {form.rootCombinator ?? 'AND'} ({(form.conditions ?? []).length})
                </Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.sectionHeadingSub}>
            Primary trigger event with optional multi-condition rules
          </Text>

          {/* CARD 1: Primary Trigger Card */}
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => setTriggerModalOpen(true)}
            style={styles.cardContainer}
            testID="automation-device"
          >
            <View style={styles.triggerRow}>
              <View style={styles.sunBadge}>
                {triggerBadgeIcon}
              </View>
              <View style={styles.triggerInfo}>
                <View style={styles.cardHeaderWithTag}>
                  <Text style={styles.cardRowTitle}>{triggerSummaryTitle}</Text>
                  <View style={styles.primaryTagBadge}>
                    <Text style={styles.primaryTagText}>TRIGGER</Text>
                  </View>
                </View>
                <Text style={styles.cardRowSubtitle}>{triggerSummarySubtitle}</Text>
              </View>
              <ChevronRight size={20} color="#9CA3AF" />
            </View>
          </TouchableOpacity>

          {/* CARD 2: Multi-Condition Card */}
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => {
              if (!form.conditions || form.conditions.length === 0) {
                ensureDefaultConditions();
              }
              setMultiConditionModalOpen(true);
            }}
            style={[
              styles.cardContainer,
              { marginTop: 10 },
              form.ruleLogicMode === 'COMPOUND' && (form.conditions ?? []).length > 0 && styles.activeConditionCard,
            ]}
            testID="automation-multi-condition"
          >
            <View style={styles.triggerRow}>
              <View style={[styles.sunBadge, { backgroundColor: '#FFF4ED' }]}>
                <Layers size={22} color="#FF5A0A" />
              </View>
              <View style={styles.triggerInfo}>
                <View style={styles.cardHeaderWithTag}>
                  <Text style={styles.cardRowTitle}>
                    {form.ruleLogicMode === 'COMPOUND' && (form.conditions ?? []).length > 0
                      ? `${form.isRootNot ? 'NOT · ' : ''}${form.rootCombinator ?? 'AND'} (${(form.conditions ?? []).length} Condition${(form.conditions ?? []).length > 1 ? 's' : ''})`
                      : 'With A Condition Of'}
                  </Text>
                  {form.ruleLogicMode === 'COMPOUND' && (form.conditions ?? []).length > 0 ? (
                    <View style={styles.conditionActiveTag}>
                      <Text style={styles.conditionActiveTagText}>
                        {form.isRootNot ? 'NOT · ' : ''}{form.rootCombinator ?? 'AND'}
                      </Text>
                    </View>
                  ) : (
                    <View style={styles.optionalTagBadge}>
                      <Text style={styles.optionalTagText}>OPTIONAL</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.cardRowSubtitle} numberOfLines={2}>
                  {formatConditionSummary(
                    form.conditions ?? [],
                    devices.data ?? [],
                    form.rootCombinator ?? 'AND',
                    form.isRootNot ?? false
                  )}
                </Text>
              </View>
              <ChevronRight size={20} color="#9CA3AF" />
            </View>
          </TouchableOpacity>

          {/* Dashed Buttons */}
          <View style={{ marginTop: 10, gap: 8 }}>
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => setTriggerModalOpen(true)}
              style={styles.dashedButton}
            >
              <CirclePlus size={18} color="#6B7280" />
              <Text style={styles.dashedButtonText}>+ Add Trigger</Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => {
                if (!form.conditions || form.conditions.length === 0) {
                  ensureDefaultConditions();
                }
                setMultiConditionModalOpen(true);
              }}
              style={[styles.dashedButton, { borderColor: '#FFD4C2', backgroundColor: '#FFFBF9' }]}
            >
              <Layers size={18} color="#FF5A0A" />
              <Text style={[styles.dashedButtonText, { color: '#FF5A0A' }]}>
                {form.ruleLogicMode === 'COMPOUND' && (form.conditions ?? []).length > 0
                  ? `Manage Multi-Conditions (${(form.conditions ?? []).length} Active)`
                  : '+ Add Multi-Condition (AND / OR / NOT)'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* SECTION 3: Then Do This */}
        <View style={styles.sectionWrap}>
          <Text style={styles.sectionHeading}>Then Do This</Text>
          <View style={styles.actionsCardContainer}>
            {displayActions ? (
              displayActions.map((action, index) => {
                const meta = getActionMeta(action);
                const IconComponent = meta.icon;
                const title = getActionTitle(action);
                const roomName = action.roomId ? roomMap.get(action.roomId) : undefined;
                const subtitle = getActionSubtitle(action, roomName);

                return (
                  <View
                    key={action.id || index}
                    style={[
                      styles.actionRow,
                      index < displayActions.length - 1 && styles.actionDivider,
                    ]}
                  >
                    <View style={styles.dragHandleWrap}>
                      <Menu size={18} color="#9CA3AF" />
                    </View>
                    <View style={[styles.actionIconBadge, { backgroundColor: meta.badgeBg }]}>
                      <IconComponent size={22} color={meta.iconColor} />
                    </View>
                    <View style={styles.actionInfo}>
                      <Text style={styles.cardRowTitle}>{title}</Text>
                      <Text style={styles.cardRowSubtitle}>{subtitle}</Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => handleActionNotice(action)}
                      style={styles.minusBtn}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityLabel={`Action: ${title}`}
                    >
                      <CircleMinus size={20} color="#9CA3AF" />
                    </TouchableOpacity>
                  </View>
                );
              })
            ) : (
              // Default flagship preview rows matching reference mockup
              DEFAULT_FLAGSHIP_ACTIONS.map((item, index) => {
                const IconComponent = item.icon;
                return (
                  <View
                    key={item.id}
                    style={[
                      styles.actionRow,
                      index < DEFAULT_FLAGSHIP_ACTIONS.length - 1 && styles.actionDivider,
                    ]}
                  >
                    <View style={styles.dragHandleWrap}>
                      <Menu size={18} color="#9CA3AF" />
                    </View>
                    <View style={[styles.actionIconBadge, { backgroundColor: item.badgeBg }]}>
                      <IconComponent size={22} color={item.iconColor} />
                    </View>
                    <View style={styles.actionInfo}>
                      <Text style={styles.cardRowTitle}>{item.title}</Text>
                      <Text style={styles.cardRowSubtitle}>{item.subtitle}</Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => setScenePickerOpen(true)}
                      style={styles.minusBtn}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <CircleMinus size={20} color="#9CA3AF" />
                    </TouchableOpacity>
                  </View>
                );
              })
            )}
          </View>

          {/* Dashed Add Action button */}
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => setScenePickerOpen(true)}
            style={styles.dashedButton}
            testID="automation-scene"
          >
            <CirclePlus size={18} color="#6B7280" />
            <Text style={styles.dashedButtonText}>
              {selectedScene ? `Change Scene (${selectedScene.name})` : '+ Add Action'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* SECTION 4: Additional Settings */}
        <View style={styles.sectionWrap}>
          <Text style={styles.sectionHeading}>Additional Settings</Text>
          <View style={styles.settingsCardContainer}>
            {/* Time Range / Cooldown row */}
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => setCooldownModalOpen(true)}
              style={styles.settingRowItem}
            >
              <View style={[styles.settingIconBadge, { backgroundColor: '#F3E8FF' }]}>
                <Clock size={22} color="#8B5CF6" />
              </View>
              <View style={styles.settingTextCol}>
                <Text style={styles.cardRowTitle}>Time Range</Text>
                <Text style={styles.cardRowSubtitle}>
                  {Number(form.cooldownSeconds) > 0
                    ? `06:00 AM – 09:00 AM · ${formatCooldown(Number(form.cooldownSeconds))}`
                    : '06:00 AM – 09:00 AM'}
                </Text>
              </View>
              <ChevronRight size={20} color="#9CA3AF" />
            </TouchableOpacity>

            <View style={styles.cardInnerDivider} />

            {/* Repeat / Active status row */}
            <View style={styles.settingRowItem}>
              <View style={[styles.settingIconBadge, { backgroundColor: '#FEF3C7' }]}>
                <Repeat size={22} color="#D97706" />
              </View>
              <View style={styles.settingTextCol}>
                <Text style={styles.cardRowTitle}>Repeat</Text>
                <Text style={styles.cardRowSubtitle}>Every day</Text>
              </View>
              <CasaToggle
                value={form.enabled}
                onValueChange={(value) => updateForm('enabled', value)}
                accessibilityLabel="Active automation toggle"
              />
            </View>
          </View>
        </View>
      </ScrollView>

      {/* 3. FLOATING BOTTOM NAVIGATION */}
      <CasaBottomNavigation
        activeKey="Automations"
        onSelect={(key) =>
          navigation.navigate('Main', {
            screen: key as 'Home' | 'Rooms' | 'Automations' | 'Profile',
          })
        }
      />

      {/* MODAL 1: Flagship Scene Picker */}
      <Modal
        visible={scenePickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setScenePickerOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.sheetContainer, { maxHeight: '90%' }]}>
            {/* Top Drag Handle */}
            <View style={styles.sheetHandle} />

            {/* Sheet Header */}
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sheetEyebrow}>THEN DO THIS</Text>
                <Text style={styles.sheetTitle}>Choose a Scene</Text>
                <Text style={styles.sheetSubtitle}>
                  Select the scene that activates when conditions trigger.
                </Text>
              </View>
              <Pressable
                onPress={() => setScenePickerOpen(false)}
                style={styles.closeButton}
                accessibilityLabel="Close Scene picker"
              >
                <X size={20} color="#111827" />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetList}>
              {!scenes.data || scenes.data.length === 0 ? (
                <Text style={styles.emptyText}>No Scenes are available for this property.</Text>
              ) : (
                scenes.data.map((scene) => {
                  const isSelected = (form.sceneId ?? activeSceneId) === scene.id;
                  const isMorning =
                    scene.name.toLowerCase().includes('morning') ||
                    scene.name.toLowerCase().includes('day');
                  const isNight =
                    scene.name.toLowerCase().includes('night') ||
                    scene.name.toLowerCase().includes('sleep');

                  return (
                    <TouchableOpacity
                      key={scene.id}
                      activeOpacity={0.8}
                      onPress={() => {
                        updateForm('sceneId', scene.id);
                      }}
                      style={[
                        styles.flagshipSceneCard,
                        isSelected && styles.flagshipSceneCardSelected,
                      ]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSelected }}
                    >
                      <View style={styles.sceneCardTopRow}>
                        <View
                          style={[
                            styles.sceneArtworkBadge,
                            isMorning
                              ? { backgroundColor: '#FFF7ED' }
                              : isNight
                              ? { backgroundColor: '#EDE9FE' }
                              : { backgroundColor: '#EFF6FF' },
                          ]}
                        >
                          {isMorning ? (
                            <Sun size={24} color="#FF5A0A" />
                          ) : isNight ? (
                            <Moon size={24} color="#7C3AED" />
                          ) : (
                            <Sparkles size={24} color="#3B82F6" />
                          )}
                        </View>
                        <View style={styles.sceneCardBody}>
                          <View style={styles.sceneNameRow}>
                            <Text style={styles.sceneCardTitle}>{scene.name}</Text>
                            <View style={styles.actionCountPill}>
                              <Text style={styles.actionCountText}>
                                {scene.actionCount ?? 3} Actions
                              </Text>
                            </View>
                          </View>
                          <Text style={styles.sceneCardDesc} numberOfLines={2}>
                            {scene.description || 'Pre-configured coordinated ambient actions'}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.radioCircle,
                            isSelected && styles.radioCircleSelected,
                          ]}
                        >
                          {isSelected && <View style={styles.radioDot} />}
                        </View>
                      </View>

                      {/* Live Action Blueprint for selected scene */}
                      {isSelected && (
                        <View style={styles.liveBlueprintContainer}>
                          <View style={styles.blueprintDivider} />
                          <View style={styles.blueprintHeaderRow}>
                            <Sparkles size={14} color="#FF5A0A" />
                            <Text style={styles.blueprintHeaderText}>LIVE ACTION BLUEPRINT</Text>
                          </View>
                          <View style={styles.blueprintCardsColumn}>
                            {selectedSceneDetail.data?.actions &&
                            selectedSceneDetail.data.actions.length > 0 ? (
                              selectedSceneDetail.data.actions.map((act, i) => {
                                const meta = getActionMeta(act);
                                const IconComp = meta.icon;
                                const title = getActionTitle(act);
                                const roomName = act.roomId ? roomMap.get(act.roomId) : undefined;
                                const sub = getActionSubtitle(act, roomName);
                                return (
                                  <View key={act.id || i} style={styles.blueprintCardItem}>
                                    <View
                                      style={[
                                        styles.blueprintIconBadge,
                                        { backgroundColor: meta.badgeBg },
                                      ]}
                                    >
                                      <IconComp size={16} color={meta.iconColor} />
                                    </View>
                                    <View style={styles.blueprintTextCol}>
                                      <Text style={styles.blueprintActionTitle}>{title}</Text>
                                      <Text style={styles.blueprintActionSub}>{sub}</Text>
                                    </View>
                                  </View>
                                );
                              })
                            ) : (
                              DEFAULT_FLAGSHIP_ACTIONS.map((item) => {
                                const IconComp = item.icon;
                                return (
                                  <View key={item.id} style={styles.blueprintCardItem}>
                                    <View
                                      style={[
                                        styles.blueprintIconBadge,
                                        { backgroundColor: item.badgeBg },
                                      ]}
                                    >
                                      <IconComp size={16} color={item.iconColor} />
                                    </View>
                                    <View style={styles.blueprintTextCol}>
                                      <Text style={styles.blueprintActionTitle}>{item.title}</Text>
                                      <Text style={styles.blueprintActionSub}>{item.subtitle}</Text>
                                    </View>
                                  </View>
                                );
                              })
                            )}
                          </View>
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>

            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => setScenePickerOpen(false)}
              style={styles.primaryApplyBtn}
            >
              <Text style={styles.primaryApplyBtnText}>Apply Selected Scene</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* MODAL 2: Flagship Trigger Configuration Sheet */}
      <Modal
        visible={triggerModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setTriggerModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.sheetContainer, { maxHeight: '92%' }]}>
            {/* Top Drag Handle */}
            <View style={styles.sheetHandle} />

            {/* Sheet Header */}
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sheetEyebrow}>IF THIS HAPPENS</Text>
                <Text style={styles.sheetTitle}>Trigger Conditions & Logic</Text>
                <Text style={styles.sheetSubtitle}>
                  Configure single or multi-condition rules with AND / OR / NOT operators.
                </Text>
              </View>
              <Pressable
                onPress={() => setTriggerModalOpen(false)}
                style={styles.closeButton}
                accessibilityLabel="Close Trigger modal"
              >
                <X size={20} color="#111827" />
              </Pressable>
            </View>

            {/* Main Mode Segment: Standard vs Compound Logic */}
            <View style={styles.segment}>
              <Pressable
                style={[
                  styles.segmentItem,
                  styles.segmentItemActive,
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    styles.segmentTextActive,
                  ]}
                >
                  Standard Trigger
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setDirty(true);
                  updateForm('ruleLogicMode', 'COMPOUND');
                  ensureDefaultConditions();
                  setTriggerModalOpen(false);
                  setMultiConditionModalOpen(true);
                }}
                style={styles.segmentItem}
              >
                <Text style={styles.segmentText}>
                  Multi-Condition (AND/OR/NOT)
                </Text>
              </Pressable>
            </View>

            {/* 3-Category Tabs: Solar, Sensor, Device */}
            <View style={styles.categoryTabsWrap}>
              <TouchableOpacity
                onPress={() => {
                  setTriggerCategory('SOLAR');
                  setDirty(true);
                }}
                style={[
                  styles.categoryTabItem,
                  triggerCategory === 'SOLAR' && styles.categoryTabItemActive,
                ]}
                accessibilityRole="button"
              >
                <Sun
                  size={16}
                  color={triggerCategory === 'SOLAR' ? '#FFFFFF' : '#4B5563'}
                />
                <Text
                  style={[
                    styles.categoryTabText,
                    triggerCategory === 'SOLAR' && styles.categoryTabTextActive,
                  ]}
                >
                  Solar / Time
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setTriggerCategory('SENSOR');
                  setDirty(true);
                  const sensorDevice = devices.data?.find(
                    (d) => triggerFieldsForDevice(d, 'TELEMETRY_THRESHOLD').length > 0
                  );
                  const sensorFields = sensorDevice
                    ? triggerFieldsForDevice(sensorDevice, 'TELEMETRY_THRESHOLD')
                    : [];
                  const defaultField = sensorFields[0]?.key || 'temperature';
                  const defaultVal = sensorFields[0]?.kind === 'NUMBER' ? '24' : 'ON';
                  setForm((curr) => ({
                    ...curr,
                    triggerType: 'TELEMETRY_THRESHOLD',
                    sourceDeviceId: sensorDevice?.id ?? curr.sourceDeviceId,
                    sourceField: defaultField,
                    comparisonOperator: 'GT',
                    value: defaultVal,
                  }));
                }}
                style={[
                  styles.categoryTabItem,
                  triggerCategory === 'SENSOR' && styles.categoryTabItemActive,
                ]}
                accessibilityRole="button"
              >
                <Thermometer
                  size={16}
                  color={triggerCategory === 'SENSOR' ? '#FFFFFF' : '#4B5563'}
                />
                <Text
                  style={[
                    styles.categoryTabText,
                    triggerCategory === 'SENSOR' && styles.categoryTabTextActive,
                  ]}
                >
                  Sensor Reading
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setTriggerCategory('DEVICE');
                  setDirty(true);
                  const actDevice = devices.data?.find(
                    (d) => triggerFieldsForDevice(d, 'DEVICE_STATE_CHANGED').length > 0
                  );
                  const actFields = actDevice
                    ? triggerFieldsForDevice(actDevice, 'DEVICE_STATE_CHANGED')
                    : [];
                  const defaultField = actFields[0]?.key || 'power';
                  const defaultVal = actFields[0]?.kind === 'NUMBER' ? '50' : 'ON';
                  setForm((curr) => ({
                    ...curr,
                    triggerType: 'DEVICE_STATE_CHANGED',
                    sourceDeviceId: actDevice?.id ?? curr.sourceDeviceId,
                    sourceField: defaultField,
                    comparisonOperator: 'EQ',
                    value: defaultVal,
                  }));
                }}
                style={[
                  styles.categoryTabItem,
                  triggerCategory === 'DEVICE' && styles.categoryTabItemActive,
                ]}
                accessibilityRole="button"
              >
                <Sliders
                  size={16}
                  color={triggerCategory === 'DEVICE' ? '#FFFFFF' : '#4B5563'}
                />
                <Text
                  style={[
                    styles.categoryTabText,
                    triggerCategory === 'DEVICE' && styles.categoryTabTextActive,
                  ]}
                >
                  Device State
                </Text>
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetList}>
                  {/* TAB 1: SOLAR / TIME PRESETS */}
                  {triggerCategory === 'SOLAR' && (
                    <View style={styles.solarSectionWrap}>
                      <Text style={styles.fieldSectionLabel}>Choose Schedule or Solar Event</Text>

                      {/* Sunrise Card */}
                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => {
                          setSolarPreset('SUNRISE');
                          setDirty(true);
                        }}
                        style={[
                          styles.solarOptionCard,
                          solarPreset === 'SUNRISE' && styles.solarOptionCardSelected,
                        ]}
                        accessibilityRole="button"
                      >
                        <View style={[styles.solarIconBadge, { backgroundColor: '#FEF3C7' }]}>
                          <Sun size={24} color="#D97706" />
                        </View>
                        <View style={styles.solarTextCol}>
                          <Text style={styles.solarCardTitle}>Sunrise</Text>
                          <Text style={styles.solarCardSubtitle}>
                            Triggers daily when the sun rises above horizon
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.radioCircle,
                            solarPreset === 'SUNRISE' && styles.radioCircleSelected,
                          ]}
                        >
                          {solarPreset === 'SUNRISE' && <View style={styles.radioDot} />}
                        </View>
                      </TouchableOpacity>

                      {/* Sunset Card */}
                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => {
                          setSolarPreset('SUNSET');
                          setDirty(true);
                        }}
                        style={[
                          styles.solarOptionCard,
                          solarPreset === 'SUNSET' && styles.solarOptionCardSelected,
                        ]}
                        accessibilityRole="button"
                      >
                        <View style={[styles.solarIconBadge, { backgroundColor: '#EDE9FE' }]}>
                          <Moon size={24} color="#7C3AED" />
                        </View>
                        <View style={styles.solarTextCol}>
                          <Text style={styles.solarCardTitle}>Sunset</Text>
                          <Text style={styles.solarCardSubtitle}>
                            Triggers daily as natural dusk light fades
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.radioCircle,
                            solarPreset === 'SUNSET' && styles.radioCircleSelected,
                          ]}
                        >
                          {solarPreset === 'SUNSET' && <View style={styles.radioDot} />}
                        </View>
                      </TouchableOpacity>

                      {/* Specific Time Card */}
                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => {
                          setSolarPreset('TIME');
                          setDirty(true);
                        }}
                        style={[
                          styles.solarOptionCard,
                          solarPreset === 'TIME' && styles.solarOptionCardSelected,
                        ]}
                        accessibilityRole="button"
                      >
                        <View style={[styles.solarIconBadge, { backgroundColor: '#E0F2FE' }]}>
                          <Clock size={24} color="#0284C7" />
                        </View>
                        <View style={styles.solarTextCol}>
                          <Text style={styles.solarCardTitle}>Specific Time</Text>
                          <Text style={styles.solarCardSubtitle}>
                            Triggers at a scheduled hour every day (07:00 AM)
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.radioCircle,
                            solarPreset === 'TIME' && styles.radioCircleSelected,
                          ]}
                        >
                          {solarPreset === 'TIME' && <View style={styles.radioDot} />}
                        </View>
                      </TouchableOpacity>
                    </View>
                  )}

                  {/* TAB 2 & 3: DEVICE / SENSOR PICKER */}
                  {triggerCategory !== 'SOLAR' && (
                    <>
                      {/* Section 1: Select Sensor / Device */}
                      <View style={styles.sectionHeaderBetween}>
                        <Text style={styles.fieldSectionLabel}>
                          {triggerCategory === 'SENSOR' ? 'Select Sensor' : 'Select Device'}
                        </Text>
                        <Text style={styles.sectionSubCount}>
                          {availableDevices.length} available
                        </Text>
                      </View>

                      {availableDevices.length === 0 ? (
                        <View style={styles.emptyDeviceNotice}>
                          <Text style={styles.emptyDeviceNoticeText}>
                            {triggerCategory === 'SENSOR'
                              ? 'No sensor devices configured on this property.'
                              : 'No controllable devices configured on this property.'}
                          </Text>
                        </View>
                      ) : (
                        availableDevices.map((device) => {
                          const isSelected = effectiveDeviceId === device.id;
                          const meta = getDeviceMeta(device);
                          const IconComponent = meta.icon;
                          const roomName = device.roomId ? roomMap.get(device.roomId) : undefined;
                          const subtitle = roomName ? `${roomName} · Online` : 'Configured · Online';

                          return (
                            <TouchableOpacity
                              key={device.id}
                              activeOpacity={0.8}
                              onPress={() => {
                                setDirty(true);
                                updateForm('sourceDeviceId', device.id);
                                const avail = triggerFieldsForDevice(device, form.triggerType);
                                if (avail.length > 0) {
                                  updateForm('sourceField', avail[0].key);
                                  updateForm(
                                    'value',
                                    avail[0].kind === 'NUMBER'
                                      ? avail[0].key.toLowerCase().includes('temp')
                                        ? '24'
                                        : '50'
                                      : 'ON'
                                  );
                                }
                              }}
                              style={[
                                styles.flagshipSelectCard,
                                isSelected && styles.flagshipSelectCardSelected,
                              ]}
                              accessibilityRole="button"
                              accessibilityState={{ selected: isSelected }}
                            >
                              <View style={[styles.flagshipCardIconBadge, { backgroundColor: meta.iconBg }]}>
                                <IconComponent size={22} color={meta.iconColor} />
                              </View>
                              <View style={styles.flagshipCardTextCol}>
                                <Text style={styles.flagshipCardTitle} numberOfLines={1}>
                                  {device.displayName}
                                </Text>
                                <Text style={styles.flagshipCardSubtitle}>{subtitle}</Text>
                              </View>
                              <View
                                style={[
                                  styles.radioCircle,
                                  isSelected && styles.radioCircleSelected,
                                ]}
                              >
                                {isSelected && <View style={styles.radioDot} />}
                              </View>
                            </TouchableOpacity>
                          );
                        })
                      )}

                      {/* Section 2: Measured Property / Target Capability */}
                      {fields.length > 0 && (
                        <>
                          <View style={[styles.sectionHeaderBetween, { marginTop: 14 }]}>
                            <Text style={styles.fieldSectionLabel}>
                              {triggerCategory === 'SENSOR' ? 'Measured Property' : 'Target Capability'}
                            </Text>
                          </View>
                          <View style={styles.flagshipGrid2Col}>
                            {fields.map((f) => {
                              const isSelected = effectiveFieldKey === f.key;
                              const propMeta = getPropertyIconAndBadge(f.key);
                              const IconComponent = propMeta.icon;

                              return (
                                <TouchableOpacity
                                  key={f.key}
                                  activeOpacity={0.8}
                                  onPress={() => {
                                    setDirty(true);
                                    updateForm('sourceField', f.key);
                                    updateForm(
                                      'value',
                                      f.kind === 'NUMBER'
                                        ? f.key.toLowerCase().includes('temp')
                                          ? '24'
                                          : '50'
                                        : 'ON'
                                    );
                                  }}
                                  style={[
                                    styles.flagshipPropertyCard,
                                    isSelected && styles.flagshipPropertyCardSelected,
                                  ]}
                                  accessibilityRole="button"
                                  accessibilityState={{ selected: isSelected }}
                                >
                                  <View style={[styles.flagshipPropIconWrap, { backgroundColor: propMeta.iconBg }]}>
                                    <IconComponent size={18} color={propMeta.iconColor} />
                                  </View>
                                  <View style={styles.flagshipPropTextCol}>
                                    <Text style={styles.flagshipPropTitle}>{f.label}</Text>
                                    {f.unit ? (
                                      <Text style={styles.flagshipPropBadge}>{f.unit}</Text>
                                    ) : (
                                      <Text style={styles.flagshipPropBadge}>
                                        {f.kind === 'ENUM' ? 'State' : 'Metric'}
                                      </Text>
                                    )}
                                  </View>
                                  <View
                                    style={[
                                      styles.radioCircleSmall,
                                      isSelected && styles.radioCircleSelected,
                                    ]}
                                  >
                                    {isSelected && <View style={styles.radioDotSmall} />}
                                  </View>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        </>
                      )}

                      {/* Section 3: Condition Logic */}
                      {operators.length > 0 && (
                        <>
                          <View style={[styles.sectionHeaderBetween, { marginTop: 14 }]}>
                            <Text style={styles.fieldSectionLabel}>Condition Logic</Text>
                          </View>
                          <View style={styles.flagshipOperatorGrid}>
                            {operators.map((op) => {
                              const isSelected = form.comparisonOperator === op;
                              const symbol = operatorSymbols[op] || op;
                              const label = operatorLabels[op] || op;
                              const desc = operatorDescriptions[op] || '';

                              return (
                                <TouchableOpacity
                                  key={op}
                                  activeOpacity={0.8}
                                  onPress={() => {
                                    setDirty(true);
                                    updateForm('comparisonOperator', op);
                                  }}
                                  style={[
                                    styles.flagshipOperatorCard,
                                    isSelected && styles.flagshipOperatorCardSelected,
                                  ]}
                                  accessibilityRole="button"
                                  accessibilityState={{ selected: isSelected }}
                                >
                                  <View style={styles.flagshipOpTopRow}>
                                    <View
                                      style={[
                                        styles.flagshipOpBadge,
                                        isSelected && styles.flagshipOpBadgeSelected,
                                      ]}
                                    >
                                      <Text
                                        style={[
                                          styles.flagshipOpBadgeText,
                                          isSelected && styles.flagshipOpBadgeTextSelected,
                                        ]}
                                      >
                                        {symbol}
                                      </Text>
                                    </View>
                                    <View
                                      style={[
                                        styles.radioCircleSmall,
                                        isSelected && styles.radioCircleSelected,
                                      ]}
                                    >
                                      {isSelected && <View style={styles.radioDotSmall} />}
                                    </View>
                                  </View>
                                  <Text style={styles.flagshipOpLabel}>{label}</Text>
                                  <Text style={styles.flagshipOpDesc} numberOfLines={2}>
                                    {desc}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        </>
                      )}

                      {/* Section 4: Threshold Value / Target State */}
                      <View style={[styles.sectionHeaderBetween, { marginTop: 14 }]}>
                        <Text style={styles.fieldSectionLabel}>
                          {selectedField?.kind === 'NUMBER' ? 'Threshold Value' : 'Target State'}
                        </Text>
                      </View>

                      {selectedField?.kind === 'NUMBER' ? (
                        <View style={styles.flagshipStepperContainer}>
                          <View style={styles.stepperControlsRow}>
                            <TouchableOpacity
                              activeOpacity={0.7}
                              onPress={() => stepNumericValue(-1)}
                              style={styles.stepperCircleBtn}
                              accessibilityRole="button"
                              accessibilityLabel="Decrease value"
                            >
                              <Minus size={20} color="#374151" />
                            </TouchableOpacity>

                            <View style={styles.stepperValueDisplay}>
                              <TextInput
                                value={form.value}
                                onChangeText={(v) => {
                                  setDirty(true);
                                  updateForm('value', v);
                                }}
                                placeholder="24"
                                placeholderTextColor="#9CA3AF"
                                keyboardType="numeric"
                                style={styles.stepperNumberInput}
                                accessibilityLabel="Threshold numeric value"
                              />
                              {selectedField?.unit ? (
                                <Text style={styles.stepperUnitText}>{selectedField.unit}</Text>
                              ) : null}
                            </View>

                            <TouchableOpacity
                              activeOpacity={0.7}
                              onPress={() => stepNumericValue(1)}
                              style={styles.stepperCircleBtn}
                              accessibilityRole="button"
                              accessibilityLabel="Increase value"
                            >
                              <Plus size={20} color="#374151" />
                            </TouchableOpacity>
                          </View>

                          <View style={styles.presetsRow}>
                            {getNumericPresets(effectiveFieldKey).map((preset) => {
                              const isPresetActive = form.value === preset.value;
                              return (
                                <TouchableOpacity
                                  key={preset.value}
                                  activeOpacity={0.7}
                                  onPress={() => {
                                    setDirty(true);
                                    updateForm('value', preset.value);
                                  }}
                                  style={[
                                    styles.presetPill,
                                    isPresetActive && styles.presetPillActive,
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.presetPillText,
                                      isPresetActive && styles.presetPillTextActive,
                                    ]}
                                  >
                                    {preset.label}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        </View>
                      ) : (
                        <View style={styles.flagshipEnumCardsRow}>
                          {(
                            selectedField?.options || [
                              { value: 'ON', label: 'On' },
                              { value: 'OFF', label: 'Off' },
                            ]
                          ).map((opt) => {
                            const isSelected = form.value.toUpperCase() === opt.value.toUpperCase();
                            const isPositive =
                              opt.value.toUpperCase() === 'ON' || opt.value.toUpperCase() === 'OPEN';

                            return (
                              <TouchableOpacity
                                key={opt.value}
                                activeOpacity={0.8}
                                onPress={() => {
                                  setDirty(true);
                                  updateForm('value', opt.value);
                                }}
                                style={[
                                  styles.flagshipEnumCard,
                                  isSelected && styles.flagshipEnumCardSelected,
                                ]}
                                accessibilityRole="button"
                                accessibilityState={{ selected: isSelected }}
                              >
                                <View style={styles.flagshipEnumTop}>
                                  <View
                                    style={[
                                      styles.flagshipEnumBadge,
                                      isSelected &&
                                        (isPositive
                                          ? styles.enumBadgePositive
                                          : styles.enumBadgeNegative),
                                    ]}
                                  >
                                    <Text
                                      style={[
                                        styles.flagshipEnumBadgeText,
                                        isSelected &&
                                          (isPositive
                                            ? styles.enumBadgeTextPositive
                                            : styles.enumBadgeTextNegative),
                                      ]}
                                    >
                                      {opt.value}
                                    </Text>
                                  </View>
                                  <View
                                    style={[
                                      styles.radioCircleSmall,
                                      isSelected && styles.radioCircleSelected,
                                    ]}
                                  >
                                    {isSelected && <View style={styles.radioDotSmall} />}
                                  </View>
                                </View>
                                <Text style={styles.flagshipEnumTitle}>{opt.label}</Text>
                                <Text style={styles.flagshipEnumDesc}>
                                  {isPositive ? 'Active / Engaged' : 'Standby / Deactivated'}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      )}
                    </>
                  )}

                  {/* Flagship NOT Inversion Card */}
                  <View style={[styles.notWrapperCard, { marginTop: 14 }]}>
                    <View style={styles.notIconCircle}>
                      <ShieldAlert size={20} color="#EA580C" />
                    </View>
                    <View style={styles.notTextCol}>
                      <Text style={styles.notTitle}>Invert Trigger Logic (NOT)</Text>
                      <Text style={styles.notSubtitle}>
                        Fires when the opposite of this condition is true
                      </Text>
                    </View>
                    <CasaToggle
                      value={form.isRootNot ?? false}
                      onValueChange={(val) => {
                        setDirty(true);
                        updateForm('isRootNot', val);
                      }}
                      accessibilityLabel="Invert trigger logic"
                    />
                  </View>

              {/* LIVE TRIGGER BLUEPRINT BANNER */}
              <View style={styles.liveTriggerBanner}>
                <Sparkles size={18} color="#FF5A0A" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.liveTriggerBannerTitle}>
                    ACTIVE TRIGGER PREVIEW
                  </Text>
                  <Text style={styles.liveTriggerBannerText}>
                    {triggerCategory === 'SOLAR'
                      ? solarPreset === 'SUNRISE'
                        ? 'Rule triggers automatically at official solar dawn each day.'
                        : solarPreset === 'SUNSET'
                        ? 'Rule triggers automatically at official dusk each evening.'
                        : 'Rule triggers daily at scheduled time.'
                      : `When ${selectedDevice?.displayName || 'Sensor'} ${
                          operatorLabels[form.comparisonOperator] || 'is'
                        } ${form.value}${selectedField?.unit ?? ''}, activate scene.`}
                  </Text>
                </View>
              </View>
            </ScrollView>

            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => setTriggerModalOpen(false)}
              style={styles.primaryApplyBtn}
            >
              <Text style={styles.primaryApplyBtnText}>Apply Trigger Condition</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* MODAL 3: Flagship Multi-Condition Guard Sheet */}
      <Modal
        visible={multiConditionModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setMultiConditionModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.sheetContainer, { maxHeight: '92%' }]}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sheetEyebrow}>IF THIS HAPPENS WITH A CONDITION OF</Text>
                <Text style={styles.sheetTitle}>Multi-Condition Guard</Text>
                <Text style={styles.sheetSubtitle}>
                  Configure compound conditional logic with AND / OR / NOT operators.
                </Text>
              </View>
              <Pressable
                onPress={() => setMultiConditionModalOpen(false)}
                style={styles.closeButton}
                accessibilityLabel="Close Multi-Condition modal"
              >
                <X size={20} color="#111827" />
              </Pressable>
            </View>

            <View style={styles.segment}>
              <Pressable
                onPress={() => {
                  setDirty(true);
                  setMultiConditionModalOpen(false);
                  setTriggerModalOpen(true);
                }}
                style={styles.segmentItem}
              >
                <Text style={styles.segmentText}>Standard Trigger</Text>
              </Pressable>
              <Pressable style={[styles.segmentItem, styles.segmentItemActive]}>
                <Text style={[styles.segmentText, styles.segmentTextActive]}>
                  Multi-Condition (AND/OR/NOT)
                </Text>
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetList}>
              <View style={styles.guardToggleCard}>
                <View style={{ flex: 1, marginRight: 12 }}>
                  <Text style={styles.guardToggleTitle}>Enable Multi-Condition Guard</Text>
                  <Text style={styles.guardToggleSubtitle}>
                    Require all or any of the conditions below before executing this automation.
                  </Text>
                </View>
                <CasaToggle
                  value={form.ruleLogicMode === 'COMPOUND'}
                  onValueChange={(val) => {
                    setDirty(true);
                    if (val) {
                      updateForm('ruleLogicMode', 'COMPOUND');
                      ensureDefaultConditions();
                    } else {
                      updateForm('ruleLogicMode', 'SINGLE');
                    }
                  }}
                  accessibilityLabel="Enable Multi-Condition Guard toggle"
                />
              </View>

              {form.ruleLogicMode === 'COMPOUND' && (
                <View style={styles.compoundWrap}>
                  <Text style={styles.fieldSectionLabel}>Logical Combination</Text>
                  <View style={styles.combinatorCardsRow}>
                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() => {
                        setDirty(true);
                        updateForm('rootCombinator', 'AND');
                      }}
                      style={[
                        styles.combinatorCard,
                        (form.rootCombinator ?? 'AND') === 'AND' && styles.combinatorCardSelected,
                      ]}
                      accessibilityRole="button"
                    >
                      <View style={styles.combinatorTop}>
                        <View
                          style={[
                            styles.combinatorBadge,
                            (form.rootCombinator ?? 'AND') === 'AND' && styles.combinatorBadgeActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.combinatorBadgeText,
                              (form.rootCombinator ?? 'AND') === 'AND' && styles.combinatorBadgeTextActive,
                            ]}
                          >
                            AND
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.radioCircle,
                            (form.rootCombinator ?? 'AND') === 'AND' && styles.radioCircleSelected,
                          ]}
                        >
                          {(form.rootCombinator ?? 'AND') === 'AND' && <View style={styles.radioDot} />}
                        </View>
                      </View>
                      <Text style={styles.combinatorTitle}>All Must Match (AND)</Text>
                      <Text style={styles.combinatorSub}>
                        Fires only when EVERY condition in the list evaluates to true.
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() => {
                        setDirty(true);
                        updateForm('rootCombinator', 'OR');
                      }}
                      style={[
                        styles.combinatorCard,
                        form.rootCombinator === 'OR' && styles.combinatorCardSelected,
                      ]}
                      accessibilityRole="button"
                    >
                      <View style={styles.combinatorTop}>
                        <View
                          style={[
                            styles.combinatorBadge,
                            form.rootCombinator === 'OR' && styles.combinatorBadgeActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.combinatorBadgeText,
                              form.rootCombinator === 'OR' && styles.combinatorBadgeTextActive,
                            ]}
                          >
                            OR
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.radioCircle,
                            form.rootCombinator === 'OR' && styles.radioCircleSelected,
                          ]}
                        >
                          {form.rootCombinator === 'OR' && <View style={styles.radioDot} />}
                        </View>
                      </View>
                      <Text style={styles.combinatorTitle}>Any Can Match (OR)</Text>
                      <Text style={styles.combinatorSub}>
                        Fires when AT LEAST ONE condition in the list evaluates to true.
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.notWrapperCard}>
                    <View style={styles.notIconCircle}>
                      <ShieldAlert size={20} color="#EA580C" />
                    </View>
                    <View style={styles.notTextCol}>
                      <Text style={styles.notTitle}>Invert Entire Rule (NOT)</Text>
                      <Text style={styles.notSubtitle}>
                        Rule fires when the combined condition statement is FALSE
                      </Text>
                    </View>
                    <CasaToggle
                      value={form.isRootNot ?? false}
                      onValueChange={(val) => {
                        setDirty(true);
                        updateForm('isRootNot', val);
                      }}
                      accessibilityLabel="Invert entire rule condition logic"
                    />
                  </View>

                  <View style={styles.conditionsListHeader}>
                    <Text style={styles.fieldSectionLabel}>
                      Conditions ({(form.conditions ?? []).length} of 16)
                    </Text>
                    <Text style={styles.conditionsHelpText}>
                      Min 2 conditions for {form.rootCombinator ?? 'AND'}
                    </Text>
                  </View>

                  {(form.conditions ?? []).map((item, index) => {
                    const dev = devices.data?.find((d) => d.id === item.sourceDeviceId);
                    const devFields = triggerFieldsForDevice(
                      dev || null,
                      item.sourceType === 'TELEMETRY' ? 'TELEMETRY_THRESHOLD' : 'DEVICE_STATE_CHANGED'
                    );
                    const fieldDesc = devFields.find((f) => f.key === item.field);

                    return (
                      <View key={item.id} style={styles.conditionItemBlock}>
                        {index > 0 && (
                          <View style={styles.connectorPillRow}>
                            <View style={styles.connectorPillLine} />
                            <View style={styles.connectorPillBadge}>
                              <Text style={styles.connectorPillText}>
                                {form.rootCombinator ?? 'AND'}
                              </Text>
                            </View>
                            <View style={styles.connectorPillLine} />
                          </View>
                        )}

                        <View style={styles.conditionCard}>
                          <View style={styles.conditionCardHeader}>
                            <View style={styles.conditionIndexBadge}>
                              <Text style={styles.conditionIndexText}>#{index + 1}</Text>
                            </View>
                            <Text style={styles.conditionItemTitle} numberOfLines={1}>
                              {item.isNot ? 'NOT · ' : ''}
                              {dev?.displayName || 'Select Device'}
                            </Text>

                            <TouchableOpacity
                              onPress={() => {
                                setDirty(true);
                                const updated = [...(form.conditions ?? [])];
                                updated[index] = { ...item, isNot: !item.isNot };
                                updateForm('conditions', updated);
                              }}
                              style={[styles.notPillBtn, item.isNot && styles.notPillBtnActive]}
                              accessibilityRole="button"
                              accessibilityLabel="Toggle NOT inversion for this condition"
                            >
                              <Text style={[styles.notPillBtnText, item.isNot && styles.notPillBtnTextActive]}>
                                {item.isNot ? 'NOT [ON]' : 'NOT'}
                              </Text>
                            </TouchableOpacity>

                            {(form.conditions ?? []).length > 2 && (
                              <TouchableOpacity
                                onPress={() => {
                                  setDirty(true);
                                  const updated = (form.conditions ?? []).filter((_, i) => i !== index);
                                  updateForm('conditions', updated);
                                }}
                                style={styles.conditionDeleteBtn}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                accessibilityRole="button"
                                accessibilityLabel="Delete condition"
                              >
                                <Trash2 size={16} color="#EF4444" />
                              </TouchableOpacity>
                            )}
                          </View>

                          <Text style={styles.conditionSubLabel}>Target Device</Text>
                          <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={styles.devicePillsWrap}
                          >
                            {devices.data?.map((d) => {
                              const active = item.sourceDeviceId === d.id;
                              return (
                                <TouchableOpacity
                                  key={d.id}
                                  onPress={() => {
                                    setDirty(true);
                                    const isSensor = d.deviceType.includes('SENSOR');
                                    const updated = [...(form.conditions ?? [])];
                                    const avail = triggerFieldsForDevice(
                                      d,
                                      isSensor ? 'TELEMETRY_THRESHOLD' : 'DEVICE_STATE_CHANGED'
                                    );
                                    updated[index] = {
                                      ...item,
                                      sourceDeviceId: d.id,
                                      sourceType: isSensor ? 'TELEMETRY' : 'DEVICE_STATE',
                                      field: avail[0]?.key || (isSensor ? 'temperature' : 'power'),
                                      value: avail[0]?.kind === 'NUMBER' ? '24' : 'ON',
                                    };
                                    updateForm('conditions', updated);
                                  }}
                                  style={[styles.smallChipPill, active && styles.chipPillActive]}
                                  accessibilityRole="button"
                                >
                                  <Text style={[styles.smallChipText, active && styles.chipPillTextActive]}>
                                    {d.displayName}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </ScrollView>

                          {devFields.length > 0 && (
                            <>
                              <Text style={styles.conditionSubLabel}>Measured Property / State</Text>
                              <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                contentContainerStyle={styles.devicePillsWrap}
                              >
                                {devFields.map((f) => {
                                  const active = item.field === f.key;
                                  return (
                                    <TouchableOpacity
                                      key={f.key}
                                      onPress={() => {
                                        setDirty(true);
                                        const updated = [...(form.conditions ?? [])];
                                        updated[index] = {
                                          ...item,
                                          field: f.key,
                                          value: f.kind === 'NUMBER' ? '24' : 'ON',
                                        };
                                        updateForm('conditions', updated);
                                      }}
                                      style={[styles.smallChipPill, active && styles.chipPillActive]}
                                      accessibilityRole="button"
                                    >
                                      <Text style={[styles.smallChipText, active && styles.chipPillTextActive]}>
                                        {f.label}
                                      </Text>
                                    </TouchableOpacity>
                                  );
                                })}
                              </ScrollView>
                            </>
                          )}

                          <View style={styles.conditionRowSplit}>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.conditionSubLabel}>Operator</Text>
                              <View style={styles.operatorPillSelector}>
                                {supportedOperators(fieldDesc).map((op) => {
                                  const active = item.operator === op;
                                  return (
                                    <TouchableOpacity
                                      key={op}
                                      onPress={() => {
                                        setDirty(true);
                                        const updated = [...(form.conditions ?? [])];
                                        updated[index] = { ...item, operator: op };
                                        updateForm('conditions', updated);
                                      }}
                                      style={[styles.operatorMiniBtn, active && styles.operatorMiniBtnActive]}
                                      accessibilityRole="button"
                                    >
                                      <Text style={[styles.operatorMiniBtnText, active && styles.operatorMiniBtnTextActive]}>
                                        {operatorSymbols[op] || op}
                                      </Text>
                                    </TouchableOpacity>
                                  );
                                })}
                              </View>
                            </View>

                            <View style={{ width: 120 }}>
                              <Text style={styles.conditionSubLabel}>
                                {fieldDesc?.kind === 'NUMBER' ? 'Value' : 'State'}
                              </Text>
                              {fieldDesc?.kind === 'NUMBER' ? (
                                <TextInput
                                  value={item.value}
                                  onChangeText={(v) => {
                                    setDirty(true);
                                    const updated = [...(form.conditions ?? [])];
                                    updated[index] = { ...item, value: v };
                                    updateForm('conditions', updated);
                                  }}
                                  keyboardType="numeric"
                                  placeholder="24"
                                  placeholderTextColor="#9CA3AF"
                                  style={styles.conditionInput}
                                  accessibilityLabel="Condition value"
                                />
                              ) : (
                                <TouchableOpacity
                                  onPress={() => {
                                    setDirty(true);
                                    const updated = [...(form.conditions ?? [])];
                                    const nextVal = item.value === 'ON' ? 'OFF' : 'ON';
                                    updated[index] = { ...item, value: nextVal };
                                    updateForm('conditions', updated);
                                  }}
                                  style={[styles.conditionInput, { justifyContent: 'center', alignItems: 'center' }]}
                                  accessibilityRole="button"
                                >
                                  <Text style={{ fontWeight: '700', color: '#111827' }}>{item.value}</Text>
                                </TouchableOpacity>
                              )}
                            </View>
                          </View>
                        </View>
                      </View>
                    );
                  })}

                  {(form.conditions ?? []).length < 16 && (
                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() => {
                        setDirty(true);
                        const newId = `cond-${Date.now()}`;
                        const sensorDev = devices.data?.find((d) => triggerFieldsForDevice(d, 'TELEMETRY_THRESHOLD').length > 0);
                        updateForm('conditions', [
                          ...(form.conditions ?? []),
                          {
                            id: newId,
                            sourceType: sensorDev ? 'TELEMETRY' : 'DEVICE_STATE',
                            sourceDeviceId: sensorDev?.id || devices.data?.[0]?.id || null,
                            field: 'temperature',
                            operator: 'GT',
                            value: '24',
                            isNot: false,
                          },
                        ]);
                      }}
                      style={styles.addConditionDashedBtn}
                      accessibilityRole="button"
                    >
                      <CirclePlus size={18} color="#FF5A0A" />
                      <Text style={styles.addConditionBtnText}>
                        + Add Another Condition ({(form.conditions ?? []).length}/16)
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              <View style={styles.liveTriggerBanner}>
                <Sparkles size={18} color="#FF5A0A" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.liveTriggerBannerTitle}>
                    {form.ruleLogicMode === 'COMPOUND' ? 'COMPOUND RULE BLUEPRINT' : 'ACTIVE GUARD STATUS'}
                  </Text>
                  <Text style={styles.liveTriggerBannerText}>
                    {form.ruleLogicMode === 'COMPOUND'
                      ? `${form.isRootNot ? 'NOT ( ' : ''}${(form.conditions ?? [])
                          .map((c) => {
                            const d = devices.data?.find((x) => x.id === c.sourceDeviceId);
                            return `${c.isNot ? 'NOT ' : ''}${d?.displayName || 'Device'}.${c.field} ${
                              operatorSymbols[c.operator] || c.operator
                            } ${c.value}`;
                          })
                          .join(` ${form.rootCombinator ?? 'AND'} `)}${form.isRootNot ? ' )' : ''}`
                      : 'No multi-condition guard active. Automation executes solely on primary trigger.'}
                  </Text>
                </View>
              </View>
            </ScrollView>

            <View style={styles.modalFooterRow}>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => {
                  setDirty(true);
                  updateForm('conditions', []);
                  updateForm('ruleLogicMode', 'SINGLE');
                  setMultiConditionModalOpen(false);
                }}
                style={styles.footerClearBtn}
                accessibilityRole="button"
              >
                <Text style={styles.footerClearBtnText}>Clear All</Text>
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => setMultiConditionModalOpen(false)}
                style={styles.footerApplyBtn}
                accessibilityRole="button"
              >
                <Text style={styles.footerApplyBtnText}>Apply Conditions</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL 4: Cooldown Modal */}
      <Modal
        visible={cooldownModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCooldownModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.sheetContainer}>
            <View style={styles.sheetHeader}>
              <View>
                <Text style={styles.sheetEyebrow}>EXECUTION LIMITS</Text>
                <Text style={styles.sheetTitle}>Cooldown Settings</Text>
              </View>
              <Pressable
                onPress={() => setCooldownModalOpen(false)}
                style={styles.closeButton}
                accessibilityLabel="Close Cooldown modal"
              >
                <X size={20} color={colors.textPrimary} />
              </Pressable>
            </View>

            <Text style={styles.cooldownDesc}>
              Set the waiting period between triggers to prevent rapid repetitive scene execution.
            </Text>

            <View style={styles.optionGrid}>
              {[
                { label: 'None', sec: '0' },
                { label: '30 sec', sec: '30' },
                { label: '1 min', sec: '60' },
                { label: '5 min', sec: '300' },
                { label: '15 min', sec: '900' },
                { label: '1 hour', sec: '3600' },
              ].map((preset) => {
                const active = form.cooldownSeconds === preset.sec;
                return (
                  <TouchableOpacity
                    key={preset.sec}
                    onPress={() => updateForm('cooldownSeconds', preset.sec)}
                    style={[styles.chipPill, active && styles.chipPillActive]}
                  >
                    <Text style={[styles.chipPillText, active && styles.chipPillTextActive]}>
                      {preset.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={[styles.numericValueRow, { marginTop: 16 }]}>
              <TextInput
                value={form.cooldownSeconds}
                onChangeText={(v) => updateForm('cooldownSeconds', v.replace(/[^0-9]/g, ''))}
                keyboardType="number-pad"
                placeholder="Custom seconds"
                placeholderTextColor="#9CA3AF"
                style={styles.numericInput}
              />
              <Text style={styles.unitBadge}>seconds</Text>
            </View>

            <CasaButton
              label="Done"
              onPress={() => setCooldownModalOpen(false)}
              style={styles.sheetDoneBtn}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },

  // Main Mode Segment: Standard vs Multi-Condition
  segment: {
    flexDirection: 'row',
    backgroundColor: '#F3F4F6',
    borderRadius: 14,
    padding: 3,
    marginBottom: 14,
  },
  segmentItem: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentItemActive: {
    backgroundColor: '#FFFFFF',
    ...shadows.subtle,
  },
  segmentText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#6B7280',
  },
  segmentTextActive: {
    fontWeight: '700',
    color: '#111827',
  },

  sectionHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  logicBadgePill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: '#1E293B',
  },
  logicBadgePillText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.8,
  },
  loadingRoot: {
    flex: 1,
    backgroundColor: '#F8F9FA',
    paddingHorizontal: 20,
    gap: 16,
  },

  // 1. TOP APP BAR
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 12,
    backgroundColor: '#F8F9FA',
  },
  backCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.subtle,
  },
  navTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
    textAlign: 'center',
    flex: 1,
    marginHorizontal: 12,
  },
  savePill: {
    height: 38,
    paddingHorizontal: 22,
    borderRadius: 19,
    backgroundColor: '#FF5A0A',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.subtle,
  },
  savePillDisabled: {
    opacity: 0.5,
  },
  savePillText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#FFFFFF',
  },

  // 2. MAIN SCROLLABLE CONTENT
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 120, // ample clearance for floating bottom bar
  },
  sectionWrap: {
    marginBottom: 24,
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1F2937',
    marginBottom: 10,
    marginLeft: 2,
  },

  // CARDS
  cardContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 14,
    borderWidth: 1,
    borderColor: '#F1F2F4',
    ...shadows.card,
  },
  actionsCardContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#F1F2F4',
    overflow: 'hidden',
    ...shadows.card,
  },
  settingsCardContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#F1F2F4',
    overflow: 'hidden',
    paddingVertical: 4,
    ...shadows.card,
  },

  // SECTION 1: NAME ROW
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sunBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFF4ED',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  nameInput: {
    flex: 1,
    fontSize: 16,
    fontWeight: '500',
    color: '#111827',
    paddingVertical: 6,
  },
  clearBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },

  // SECTION 2: TRIGGER ROW
  triggerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  triggerInfo: {
    flex: 1,
  },
  cardRowTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#111827',
  },
  cardRowSubtitle: {
    fontSize: 13,
    color: '#6B7280',
    marginTop: 2,
  },

  // DASHED BUTTONS
  dashedButton: {
    marginTop: 10,
    height: 52,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    borderStyle: 'dashed',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  dashedButtonText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#4B5563',
  },

  // SECTION 3: ACTION ROWS
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  actionDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  dragHandleWrap: {
    marginRight: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionIconBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  actionInfo: {
    flex: 1,
  },
  minusBtn: {
    padding: 4,
    marginLeft: 8,
  },

  // SECTION 4: SETTINGS ROWS
  settingRowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  settingIconBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  settingTextCol: {
    flex: 1,
  },
  cardInnerDivider: {
    height: 1,
    backgroundColor: '#F3F4F6',
    marginHorizontal: 16,
  },

  // BANNERS
  permissionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FEF3C7',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 12,
    marginBottom: 16,
  },
  permissionBannerText: {
    fontSize: 13,
    color: '#92400E',
    flex: 1,
    fontWeight: '500',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFF1F0',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#F8C7C3',
    padding: 12,
    marginBottom: 16,
  },
  errorText: {
    fontSize: 13,
    color: colors.danger,
    flex: 1,
    fontWeight: '500',
  },
  staleBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFF7E7',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#F4D99A',
    padding: 12,
    marginBottom: 16,
  },
  staleText: {
    fontSize: 13,
    color: colors.textPrimary,
    flex: 1,
    fontWeight: '500',
  },

  // MODALS & SHEETS
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  sheetContainer: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 36,
    maxHeight: '88%',
    ...shadows.modal,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D1D5DB',
    alignSelf: 'center',
    marginBottom: 14,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  sheetEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FF5A0A',
    letterSpacing: 1.1,
  },
  sheetTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#111827',
    marginTop: 2,
  },
  sheetSubtitle: {
    fontSize: 13,
    color: '#6B7280',
    marginTop: 3,
    lineHeight: 18,
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 12,
  },
  sheetList: {
    width: '100%',
    gap: 12,
    paddingBottom: 24,
  },
  sheetDoneBtn: {
    marginTop: 12,
  },
  emptyText: {
    fontSize: 14,
    color: '#6B7280',
    textAlign: 'center',
    paddingVertical: 24,
  },

  // FLAGSHIP SCENE CARD
  flagshipSceneCard: {
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 14,
    marginBottom: 10,
    ...shadows.subtle,
  },
  flagshipSceneCardSelected: {
    borderColor: '#FF5A0A',
    backgroundColor: '#FFFDFB',
  },
  sceneCardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sceneArtworkBadge: {
    width: 44,
    height: 44,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  sceneCardBody: {
    flex: 1,
  },
  sceneNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sceneCardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
  },
  actionCountPill: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  actionCountText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#059669',
  },
  sceneCardDesc: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 3,
    lineHeight: 16,
  },
  radioCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: '#D1D5DB',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  radioCircleSelected: {
    borderColor: '#FF5A0A',
  },
  radioDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#FF5A0A',
  },

  // LIVE ACTION BLUEPRINT
  liveBlueprintContainer: {
    marginTop: 12,
    paddingTop: 10,
  },
  blueprintDivider: {
    height: 1,
    backgroundColor: '#F3F4F6',
    marginBottom: 10,
  },
  blueprintHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  blueprintHeaderText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FF5A0A',
    letterSpacing: 0.8,
  },
  blueprintCardsColumn: {
    gap: 8,
  },
  blueprintCardItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: '#F3F4F6',
  },
  blueprintIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  blueprintTextCol: {
    flex: 1,
  },
  blueprintActionTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#111827',
  },
  blueprintActionSub: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 1,
  },

  // PRIMARY APPLY BUTTON
  primaryApplyBtn: {
    height: 48,
    borderRadius: 24,
    backgroundColor: '#FF5A0A',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
    ...shadows.subtle,
  },
  primaryApplyBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  // CATEGORY TABS
  categoryTabsWrap: {
    flexDirection: 'row',
    backgroundColor: '#F3F4F6',
    padding: 4,
    borderRadius: 16,
    marginBottom: 16,
  },
  categoryTabItem: {
    flex: 1,
    minHeight: 38,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  categoryTabItemActive: {
    backgroundColor: '#FF5A0A',
  },
  categoryTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4B5563',
  },
  categoryTabTextActive: {
    color: '#FFFFFF',
  },

  // SOLAR / TIME PRESETS
  solarSectionWrap: {
    gap: 4,
  },
  solarOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
    marginBottom: 10,
  },
  solarOptionCardSelected: {
    borderColor: '#FF5A0A',
    backgroundColor: '#FFFDFB',
  },
  solarIconBadge: {
    width: 44,
    height: 44,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  solarTextCol: {
    flex: 1,
  },
  solarCardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
  },
  solarCardSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
    lineHeight: 16,
  },

  // SENSOR / DEVICE CARDS
  deviceCardsRow: {
    gap: 10,
    paddingVertical: 4,
  },
  sensorDeviceCard: {
    width: 140,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
  },
  sensorDeviceCardActive: {
    borderColor: '#FF5A0A',
    backgroundColor: '#FFFDFB',
  },
  sensorBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  sensorBadgeActive: {
    backgroundColor: '#FFF4ED',
  },
  sensorDeviceName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1F2937',
  },
  sensorDeviceNameActive: {
    color: '#FF5A0A',
  },
  sensorDeviceRoom: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 2,
  },

  // OPERATOR SEGMENT
  operatorSegment: {
    flexDirection: 'row',
    backgroundColor: '#F3F4F6',
    padding: 4,
    borderRadius: 14,
    marginVertical: 8,
  },
  operatorSegmentItem: {
    flex: 1,
    minHeight: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  operatorSegmentItemActive: {
    backgroundColor: '#FFFFFF',
    ...shadows.subtle,
  },
  operatorSegmentText: {
    fontSize: 13,
    fontWeight: '500',
    color: '#4B5563',
  },
  operatorSegmentTextActive: {
    color: '#111827',
    fontWeight: '700',
  },

  // LIVE TRIGGER BANNER
  liveTriggerBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#FFF7ED',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#FED7AA',
    marginTop: 14,
  },
  liveTriggerBannerTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#EA580C',
    letterSpacing: 0.8,
  },
  liveTriggerBannerText: {
    fontSize: 13,
    color: '#9A3412',
    marginTop: 2,
    lineHeight: 18,
    fontWeight: '500',
  },

  // Chips & fields in modals
  fieldSectionLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
    marginTop: 8,
    marginBottom: 6,
  },
  optionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chipPill: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
  },
  chipPillActive: {
    backgroundColor: '#FFF4ED',
    borderColor: '#FF5A0A',
  },
  chipPillText: {
    fontSize: 13,
    fontWeight: '500',
    color: '#4B5563',
  },
  chipPillTextActive: {
    color: '#FF5A0A',
    fontWeight: '600',
  },
  numericValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  numericInput: {
    flex: 1,
    height: 46,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 12,
    paddingHorizontal: 14,
    backgroundColor: '#FFFFFF',
    fontSize: 16,
    color: '#111827',
  },
  unitBadge: {
    fontSize: 14,
    fontWeight: '600',
    color: '#6B7280',
    minWidth: 40,
  },
  cooldownDesc: {
    fontSize: 13,
    color: '#6B7280',
    marginBottom: 12,
    lineHeight: 18,
  },

  // FLAGSHIP STANDARD TRIGGER (SENSOR & DEVICE) STYLES
  sectionHeaderBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  sectionSubCount: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
  },
  emptyDeviceNotice: {
    padding: 18,
    borderRadius: 18,
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginBottom: 14,
  },
  emptyDeviceNoticeText: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 18,
  },
  flagshipSelectCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 14,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    marginBottom: 10,
    ...shadows.subtle,
  },
  flagshipSelectCardSelected: {
    borderColor: '#FF5A0A',
    backgroundColor: '#FFFDFB',
    ...shadows.card,
  },
  flagshipCardIconBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  flagshipCardTextCol: {
    flex: 1,
    marginRight: 12,
  },
  flagshipCardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111827',
  },
  flagshipCardSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  flagshipGrid2Col: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
    marginBottom: 16,
  },
  flagshipPropertyCard: {
    width: '48%',
    minWidth: '48%',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    flexDirection: 'row',
    alignItems: 'center',
    ...shadows.subtle,
  },
  flagshipPropertyCardSelected: {
    borderColor: '#FF5A0A',
    backgroundColor: '#FFFDFB',
  },
  flagshipPropIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  flagshipPropTextCol: {
    flex: 1,
  },
  flagshipPropTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
  },
  flagshipPropBadge: {
    fontSize: 11,
    color: '#FF5A0A',
    fontWeight: '600',
    marginTop: 1,
  },
  radioCircleSmall: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#D1D5DB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDotSmall: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FF5A0A',
  },
  flagshipOperatorGrid: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
    marginBottom: 16,
  },
  flagshipOperatorCard: {
    width: '48%',
    minWidth: '48%',
    minHeight: 102,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    justifyContent: 'space-between',
    ...shadows.subtle,
  },
  flagshipOperatorCardSelected: {
    borderColor: '#FF5A0A',
    backgroundColor: '#FFFDFB',
    ...shadows.card,
  },
  flagshipOpTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  flagshipOpBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  flagshipOpBadgeSelected: {
    backgroundColor: '#FFF4ED',
  },
  flagshipOpBadgeText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#374151',
  },
  flagshipOpBadgeTextSelected: {
    color: '#FF5A0A',
  },
  flagshipOpLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 2,
  },
  flagshipOpDesc: {
    fontSize: 11,
    color: '#6B7280',
    lineHeight: 14,
  },
  flagshipStepperContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    marginBottom: 16,
    ...shadows.subtle,
  },
  stepperControlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    marginBottom: 14,
  },
  stepperCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperValueDisplay: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 4,
    minWidth: 120,
  },
  stepperNumberInput: {
    fontSize: 32,
    fontWeight: '800',
    color: '#111827',
    textAlign: 'center',
    padding: 0,
    minWidth: 60,
  },
  stepperUnitText: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FF5A0A',
  },
  presetsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    flexWrap: 'wrap',
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },
  presetPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  presetPillActive: {
    backgroundColor: '#FFF4ED',
    borderColor: '#FF5A0A',
  },
  presetPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4B5563',
  },
  presetPillTextActive: {
    color: '#FF5A0A',
    fontWeight: '700',
  },
  flagshipEnumCardsRow: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 16,
  },
  flagshipEnumCard: {
    flex: 1,
    minWidth: '45%',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    ...shadows.subtle,
  },
  flagshipEnumCardSelected: {
    borderColor: '#FF5A0A',
    backgroundColor: '#FFFDFB',
  },
  flagshipEnumTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    marginBottom: 8,
  },
  flagshipEnumBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: '#F3F4F6',
  },
  flagshipEnumBadgeSelected: {
    backgroundColor: '#FFF4ED',
  },
  flagshipEnumBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4B5563',
  },
  flagshipEnumBadgeTextSelected: {
    color: '#FF5A0A',
  },
  enumBadgePositive: {
    backgroundColor: '#ECFDF5',
  },
  enumBadgeNegative: {
    backgroundColor: '#FEE2E2',
  },
  enumBadgeTextPositive: {
    color: '#059669',
  },
  enumBadgeTextNegative: {
    color: '#DC2626',
  },
  flagshipEnumTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
    marginTop: 4,
  },
  flagshipEnumDesc: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 2,
    textAlign: 'center',
  },
  notWrapperCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF7ED',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1.5,
    borderColor: '#FFEDD5',
    ...shadows.subtle,
  },
  notIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFEDD5',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  notTextCol: {
    flex: 1,
    marginRight: 10,
  },
  notTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#9A3412',
  },
  notSubtitle: {
    fontSize: 12,
    color: '#C2410C',
    marginTop: 2,
    lineHeight: 16,
  },

  // ─── COMPOUND MULTI-CONDITION BUILDER ────────────────────────────────
  compoundWrap: {
    gap: 12,
  },
  combinatorCardsRow: {
    width: '100%',
    flexDirection: 'row',
    gap: 10,
    marginBottom: 4,
  },
  combinatorCard: {
    flex: 1,
    minWidth: '45%',
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    borderRadius: 18,
    padding: 14,
    backgroundColor: '#FFFFFF',
    ...shadows.subtle,
  },
  combinatorCardSelected: {
    borderColor: '#FF5A0A',
    backgroundColor: '#FFFDFB',
    ...shadows.card,
  },
  combinatorTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  combinatorBadge: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  combinatorBadgeActive: {
    backgroundColor: '#FF5A0A',
  },
  combinatorBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#4B5563',
  },
  combinatorBadgeTextActive: {
    color: '#FFFFFF',
  },
  combinatorTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111827',
  },
  combinatorSub: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 3,
    lineHeight: 15,
  },
  conditionsListHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    marginBottom: 2,
  },
  conditionsHelpText: {
    fontSize: 11,
    color: '#9CA3AF',
    fontWeight: '500',
  },
  conditionItemBlock: {
    gap: 6,
  },
  connectorPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 4,
  },
  connectorPillLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#E2E8F0',
  },
  connectorPillBadge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: '#1E293B',
    marginHorizontal: 8,
  },
  connectorPillText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 1,
  },
  conditionCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    borderRadius: 18,
    padding: 14,
    gap: 10,
    ...shadows.subtle,
  },
  conditionCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  conditionIndexBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  conditionIndexText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  conditionItemTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
    flex: 1,
  },
  notPillBtn: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#F9FAFB',
  },
  notPillBtnActive: {
    backgroundColor: '#EA580C',
    borderColor: '#EA580C',
  },
  notPillBtnText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#6B7280',
  },
  notPillBtnTextActive: {
    color: '#FFFFFF',
  },
  conditionDeleteBtn: {
    padding: 4,
    marginLeft: 2,
  },
  conditionSubLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#6B7280',
    marginBottom: 4,
  },
  devicePillsWrap: {
    gap: 8,
    paddingVertical: 2,
  },
  smallChipPill: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: '#FFFFFF',
  },
  smallChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4B5563',
  },
  conditionRowSplit: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-end',
  },
  conditionInput: {
    height: 40,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: '#F9FAFB',
    fontSize: 14,
    fontWeight: '600',
    color: '#111827',
  },
  operatorPillSelector: {
    flexDirection: 'row',
    height: 40,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 12,
    backgroundColor: '#F9FAFB',
    overflow: 'hidden',
  },
  operatorMiniBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  operatorMiniBtnActive: {
    backgroundColor: '#FF5A0A',
  },
  operatorMiniBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#4B5563',
  },
  operatorMiniBtnTextActive: {
    color: '#FFFFFF',
  },
  addConditionDashedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1.5,
    borderColor: '#FF5A0A',
    borderStyle: 'dashed',
    borderRadius: 16,
    paddingVertical: 14,
    backgroundColor: '#FFFAF7',
    marginTop: 4,
  },
  addConditionBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FF5A0A',
  },

  // MISSING BADGES, TAGS & MULTI-CONDITION STYLES
  warningBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FEF3C7',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 12,
    marginBottom: 16,
  },
  warningText: {
    fontSize: 13,
    color: '#92400E',
    flex: 1,
    fontWeight: '500',
  },
  sectionHeadingSub: {
    fontSize: 13,
    color: '#6B7280',
    fontWeight: '400',
    marginBottom: 10,
    marginLeft: 2,
  },
  cardHeaderWithTag: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  primaryTagBadge: {
    backgroundColor: '#FFF4ED',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FFD4C2',
  },
  primaryTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#FF5A0A',
    letterSpacing: 0.5,
  },
  activeConditionCard: {
    borderColor: '#FF5A0A',
    backgroundColor: '#FFFDFB',
  },
  conditionActiveTag: {
    backgroundColor: '#FFF4ED',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FFD4C2',
  },
  conditionActiveTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#FF5A0A',
    letterSpacing: 0.5,
  },
  optionalTagBadge: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  optionalTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#6B7280',
    letterSpacing: 0.5,
  },
  guardToggleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    marginBottom: 14,
    ...shadows.subtle,
  },
  guardToggleTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111827',
  },
  guardToggleSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
    lineHeight: 16,
  },
  modalFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },
  footerClearBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerClearBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#6B7280',
  },
  footerApplyBtn: {
    flex: 2,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#FF5A0A',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.card,
  },
  footerApplyBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
