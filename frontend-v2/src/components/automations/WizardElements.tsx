'use client';

import { Activity, AirVent, Blinds, Droplets, Flame, Layers3, Lightbulb, Moon, Play, Snowflake, Sparkles, Sun, Thermometer } from 'lucide-react';
import type { ConditionNode, ConditionPredicate } from '@/types/rule';
import type { Device, Room } from '@/types/domain';
import styles from './Wizard.module.css';

export function WizardIcon({ field = '', large = false }: { field?: string | null; large?: boolean }) {
  const key = (field ?? '').toLowerCase();
  const [Icon, tone] = key.includes('gas') ? [Flame, styles.orange] : key.includes('humidity') ? [Droplets, styles.blue] : key.includes('temperature') ? [Thermometer, styles.purple] : key.includes('curtain') || key === 'state' || key === 'position' ? [Blinds, styles.purple] : key.includes('climate') || key.includes('hvac') ? [AirVent, styles.blue] : key.includes('cool') ? [Snowflake, styles.blue] : key.includes('night') ? [Moon, styles.purple] : key.includes('morning') ? [Sun, styles.orange] : key.includes('power') || key.includes('light') || key === 'brightness' ? [Lightbulb, styles.orange] : key.includes('scene') || key === 'then' ? [Play, styles.purple] : key === 'telemetry' ? [Activity, styles.blue] : key === 'conditions' ? [Sparkles, styles.purple] : [Layers3, styles.purple];
  return <span className={`${styles.icon} ${tone} ${large ? styles.large : ''}`}><Icon /></span>;
}
export function conditionUnit(field: string) { return field === 'temperature' || field === 'targetTemperature' ? '°C' : ['humidity', 'gasLevelPercent', 'gas', 'brightness', 'position'].includes(field) ? '%' : ''; }
export function conditionOperator(operator: string) { return ({ GT: 'is above', GTE: 'is at least', LT: 'is below', LTE: 'is at most', EQ: 'equals', NEQ: 'does not equal' } as Record<string, string>)[operator] ?? operator; }
const symbol = (operator: string) => ({ GT: '>', GTE: '≥', LT: '<', LTE: '≤', EQ: '=', NEQ: '≠' } as Record<string, string>)[operator] ?? operator;
export function treeLeaves(tree: ConditionNode | null): ConditionPredicate[] { return !tree ? [] : tree.type === 'PREDICATE' ? [tree] : tree.type === 'NOT' ? treeLeaves(tree.child) : tree.children.flatMap(treeLeaves); }
type Result = 'TRUE' | 'FALSE' | 'UNKNOWN';
function actual(node: ConditionPredicate, devices: Device[]): unknown {
  const device = devices.find((item) => Number(item.id) === node.sourceDeviceId);
  return !device || device.status !== 'online' ? undefined : device.properties[node.field];
}
function evaluate(tree: ConditionNode, devices: Device[]): Result {
  if (tree.type === 'PREDICATE') {
    const value = actual(tree, devices); const expected = tree.value;
    if (value == null || (typeof value !== 'number' && typeof value !== 'string')) return 'UNKNOWN';
    if (typeof expected === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) return 'UNKNOWN';
    const result = tree.operator === 'EQ' ? value === expected : tree.operator === 'NEQ' ? value !== expected : typeof value !== 'number' || typeof expected !== 'number' ? null : tree.operator === 'GT' ? value > expected : tree.operator === 'GTE' ? value >= expected : tree.operator === 'LT' ? value < expected : value <= expected;
    return result == null ? 'UNKNOWN' : result ? 'TRUE' : 'FALSE';
  }
  if (tree.type === 'NOT') { const child = evaluate(tree.child, devices); return child === 'UNKNOWN' ? child : child === 'TRUE' ? 'FALSE' : 'TRUE'; }
  const children = tree.children.map((child) => evaluate(child, devices));
  return tree.type === 'AND' ? children.includes('FALSE') ? 'FALSE' : children.includes('UNKNOWN') ? 'UNKNOWN' : 'TRUE' : children.includes('TRUE') ? 'TRUE' : children.includes('UNKNOWN') ? 'UNKNOWN' : 'FALSE';
}
export function ConditionRails({ tree, devices, rooms }: { tree: ConditionNode | null; devices: Device[]; rooms: Room[] }) {
  const leaves = treeLeaves(tree); const result = tree ? evaluate(tree, devices) : 'TRUE';
  const unique = leaves.filter((leaf, index) => leaves.findIndex((other) => other.sourceDeviceId === leaf.sourceDeviceId && other.field === leaf.field) === index);
  return <><section className={styles.card}><h3>Logic Preview</h3><p className={styles.subtitle}>Visual representation of your conditions.</p><div className={styles.logicTree}>{tree ? <LogicNode tree={tree} devices={devices} /> : <p className={styles.muted}>No additional conditions.</p>}</div></section><section className={styles.card}><h3>Condition Health</h3><p className={`${styles.row} ${styles.subtitle}`} style={{ gap: 8 }}><span className={styles.statusDot} />Live data from your devices</p><div className={styles.healthRows}>{unique.map((leaf) => { const device = devices.find((item) => Number(item.id) === leaf.sourceDeviceId); const value = actual(leaf, devices); return <div key={`${leaf.sourceDeviceId}-${leaf.field}`} className={styles.healthRow}><WizardIcon field={leaf.field} /><div><strong>{device?.name ?? 'Unavailable device'}</strong><p>{rooms.find((room) => room.id === device?.roomId)?.name ?? 'Room unavailable'}</p></div><span className={styles.healthValue}>{value == null ? 'Unavailable' : `${String(value)}${conditionUnit(leaf.field)}`}</span><span className={styles.statusDot} style={{ background: value == null ? '#c2c6d4' : '#2ec494' }} /></div>; })}</div><hr className={styles.divider} /><div className={styles.healthRow}><WizardIcon field="conditions" /><div><strong>Current Result</strong><p>{result === 'TRUE' ? 'Conditions are met' : result === 'FALSE' ? 'Conditions are not met' : 'A current value is unavailable'}</p></div><span className={styles.badge} style={{ background: result === 'TRUE' ? '#e8faf1' : result === 'FALSE' ? '#ffe6eb' : '#f1f2f7', color: result === 'TRUE' ? '#1aa16d' : result === 'FALSE' ? '#e44466' : '#7a839e' }}>{result === 'TRUE' ? 'Met' : result === 'FALSE' ? 'Not met' : 'Unknown'}</span></div></section></>;
}
function LogicNode({ tree, devices }: { tree: ConditionNode; devices: Device[] }) {
  if (tree.type === 'PREDICATE') return <div className={styles.logicNode}><div className={styles.logicLeaf}><WizardIcon field={tree.field} /><div><strong style={{ fontWeight: 500 }}>{devices.find((device) => Number(device.id) === tree.sourceDeviceId)?.name ?? 'Unavailable device'}</strong><p className={styles.muted}>{tree.field === 'gasLevelPercent' ? 'gas level' : tree.field} {symbol(tree.operator)} {String(tree.value)}{conditionUnit(tree.field)}</p></div></div></div>;
  return <div><div className={styles.logicGroup}><span className={styles.pill}>{tree.type}</span>{tree.type === 'AND' ? 'All conditions must be true' : tree.type === 'OR' ? 'Any condition must be true' : 'Condition must not be true'}</div><div style={{ marginLeft: 8 }}>{(tree.type === 'NOT' ? [tree.child] : tree.children).map((child, index) => <LogicNode key={index} tree={child} devices={devices} />)}</div></div>;
}
