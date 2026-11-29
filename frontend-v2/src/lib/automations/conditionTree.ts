import { z } from 'zod';
import type { ConditionNode, ConditionPredicate, ConditionSourceType, RuleComparisonOperator } from '@/types/rule';
import type { Device } from '@/types/domain';

const operators: RuleComparisonOperator[] = ['GT', 'GTE', 'LT', 'LTE', 'EQ', 'NEQ'];
const conditionNodeSchema: z.ZodType<ConditionNode> = z.lazy(() => z.discriminatedUnion('type', [
  z.object({
    type: z.literal('PREDICATE'),
    sourceType: z.enum(['TELEMETRY', 'DEVICE_STATE']),
    sourceDeviceId: z.number().int().positive(),
    field: z.string().min(1).max(50),
    operator: z.enum(operators as [RuleComparisonOperator, ...RuleComparisonOperator[]]),
    value: z.unknown(),
  }).strict(),
  z.object({ type: z.literal('AND'), children: z.array(z.lazy(() => conditionNodeSchema)).min(2).max(16) }).strict(),
  z.object({ type: z.literal('OR'), children: z.array(z.lazy(() => conditionNodeSchema)).min(2).max(16) }).strict(),
  z.object({ type: z.literal('NOT'), child: z.lazy(() => conditionNodeSchema) }).strict(),
]) as z.ZodType<ConditionNode>);

export const MAX_CONDITION_DEPTH = 8;
export const MAX_CONDITION_NODES = 64;
export const MAX_CONDITION_SIZE = 16 * 1024;

export type ConditionIssue = { path: string; message: string };

export function parseConditionTree(value: unknown): ConditionNode | null {
  if (value == null || value === '') return null;
  let candidate: unknown = value;
  if (typeof value === 'string') {
    try { candidate = JSON.parse(value) as unknown; } catch { throw new Error('Condition tree is not valid JSON.'); }
  }
  const parsed = conditionNodeSchema.safeParse(candidate);
  if (!parsed.success) throw new Error(parsed.error.issues.map((issue) => `${issue.path.join('.') || 'tree'}: ${issue.message}`).join('; '));
  const metrics = measureConditionTree(parsed.data);
  if (metrics.depth > MAX_CONDITION_DEPTH) throw new Error(`Condition tree depth cannot exceed ${MAX_CONDITION_DEPTH}.`);
  if (metrics.nodes > MAX_CONDITION_NODES) throw new Error(`Condition tree cannot contain more than ${MAX_CONDITION_NODES} nodes.`);
  const json = JSON.stringify(parsed.data);
  if (new TextEncoder().encode(json).length > MAX_CONDITION_SIZE) throw new Error('Condition tree must be 16 KB or smaller.');
  return parsed.data;
}

export function serializeConditionTree(tree: ConditionNode | null): ConditionNode | null {
  return tree ? parseConditionTree(JSON.parse(JSON.stringify(tree))) : null;
}

export function measureConditionTree(tree: ConditionNode): { depth: number; nodes: number } {
  if (tree.type === 'PREDICATE') return { depth: 1, nodes: 1 };
  if (tree.type === 'NOT') {
    const child = measureConditionTree(tree.child);
    return { depth: child.depth + 1, nodes: child.nodes + 1 };
  }
  return tree.children.reduce((acc, child) => {
    const current = measureConditionTree(child);
    return { depth: Math.max(acc.depth, current.depth + 1), nodes: acc.nodes + current.nodes };
  }, { depth: 1, nodes: 1 });
}

export function conditionSummary(tree: ConditionNode | null, resolveDevice?: (id: number) => string | undefined): string {
  if (!tree) return 'No additional conditions';
  const name = (id: number) => resolveDevice?.(id) ?? `Device ${id}`;
  const predicate = (node: ConditionPredicate) => `${name(node.sourceDeviceId)} ${node.field} ${operatorLabel(node.operator).toLowerCase()} ${String(node.value)}`;
  if (tree.type === 'PREDICATE') return predicate(tree);
  if (tree.type === 'NOT') return `not (${conditionSummary(tree.child, resolveDevice)})`;
  const joiner = tree.type === 'AND' ? ' and ' : ' or ';
  return tree.children.map((child) => child.type === 'PREDICATE' ? predicate(child) : `(${conditionSummary(child, resolveDevice)})`).join(joiner);
}

export function operatorLabel(operator: string): string {
  return { GT: 'Greater than', GTE: 'At least', LT: 'Less than', LTE: 'At most', EQ: 'Equals', NEQ: 'Not equal to' }[operator] ?? operator;
}

export function fieldRegistry(device: Pick<Device, 'type'>, sourceType: ConditionSourceType): Array<{ field: string; label: string; kind: 'numeric' | 'enum'; values?: string[] }> {
  if (sourceType === 'TELEMETRY') return [
    { field: 'temperature', label: 'Temperature', kind: 'numeric' },
    { field: 'humidity', label: 'Humidity', kind: 'numeric' },
    // Keep the UI aligned with the backend's canonical registry key. The
    // simulator still publishes gasLevelPercent, so this avoids creating a
    // condition that the API would silently canonicalize later.
    { field: 'gasLevelPercent', label: 'Gas level', kind: 'numeric' },
  ];
  if (device.type === 'lighting') return [{ field: 'power', label: 'Power', kind: 'enum', values: ['ON', 'OFF'] }, { field: 'brightness', label: 'Brightness', kind: 'numeric' }];
  if (device.type === 'curtain') return [{ field: 'state', label: 'State', kind: 'enum', values: ['OPEN', 'CLOSED'] }, { field: 'position', label: 'Position', kind: 'numeric' }];
  if (device.type === 'hvac') return [{ field: 'power', label: 'Power', kind: 'enum', values: ['ON', 'OFF'] }, { field: 'targetTemperature', label: 'Target temperature', kind: 'numeric' }];
  return [];
}

export function operatorsForField(field: { kind: 'numeric' | 'enum' }): RuleComparisonOperator[] {
  return field.kind === 'enum' ? ['EQ', 'NEQ'] : operators;
}

export function cloneConditionNode<T extends ConditionNode>(node: T): T {
  return JSON.parse(JSON.stringify(node)) as T;
}
