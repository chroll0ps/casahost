import { describe, expect, it } from 'vitest';
import { conditionSummary, fieldRegistry, measureConditionTree, parseConditionTree } from './conditionTree';

describe('condition tree contract', () => {
  it('strictly parses canonical nested nodes', () => {
    const tree = parseConditionTree({ type: 'AND', children: [
      { type: 'PREDICATE', sourceType: 'TELEMETRY', sourceDeviceId: 11, field: 'temperature', operator: 'GTE', value: 28 },
      { type: 'NOT', child: { type: 'PREDICATE', sourceType: 'DEVICE_STATE', sourceDeviceId: 13, field: 'power', operator: 'EQ', value: 'OFF' } },
    ] });
    expect(tree?.type).toBe('AND');
    expect(measureConditionTree(tree!)).toEqual({ depth: 3, nodes: 4 });
  });

  it('rejects unknown fields and undersized groups', () => {
    expect(() => parseConditionTree({ type: 'AND', children: [{ type: 'PREDICATE' }], extra: true })).toThrow();
    expect(() => parseConditionTree({ type: 'NOT', child: { type: 'PREDICATE', sourceType: 'TELEMETRY', sourceDeviceId: 1, field: 'temperature', operator: 'GTE', value: 20 }, extra: true })).toThrow();
  });

  it('creates a compact human-readable summary', () => {
    const tree = parseConditionTree({ type: 'OR', children: [
      { type: 'PREDICATE', sourceType: 'TELEMETRY', sourceDeviceId: 1, field: 'temperature', operator: 'GTE', value: 28 },
      { type: 'PREDICATE', sourceType: 'TELEMETRY', sourceDeviceId: 2, field: 'humidity', operator: 'LT', value: 60 },
    ] });
    expect(conditionSummary(tree, (id) => id === 1 ? 'Temperature Sensor' : 'Humidity Sensor')).toContain('Temperature Sensor');
    expect(conditionSummary(tree, (id) => id === 1 ? 'Temperature Sensor' : 'Humidity Sensor')).toContain('or');
  });

  it('enforces bounded trees and the canonical gas field', () => {
    const predicate = { type: 'PREDICATE' as const, sourceType: 'TELEMETRY' as const, sourceDeviceId: 1, field: 'temperature', operator: 'GTE' as const, value: 28 };
    expect(() => parseConditionTree({ type: 'AND', children: Array.from({ length: 17 }, () => predicate) })).toThrow();
    expect(fieldRegistry({ type: 'sensor' }, 'TELEMETRY').map((item) => item.field)).toContain('gasLevelPercent');
  });
});
