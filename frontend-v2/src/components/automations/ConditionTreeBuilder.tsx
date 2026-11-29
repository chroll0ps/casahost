'use client';

import { useState } from 'react';
import { ChevronDown, FileText, MoreVertical, Plus } from 'lucide-react';
import type { ConditionNode, ConditionPredicate, RuleComparisonOperator } from '@/types/rule';
import type { Device } from '@/types/domain';
import { conditionSummary, fieldRegistry, measureConditionTree, operatorsForField, serializeConditionTree } from '@/lib/automations/conditionTree';
import { WizardIcon, conditionUnit, conditionOperator } from './WizardElements';
import styles from './Wizard.module.css';

type Path = number[];
function predicateFor(device: Device): ConditionPredicate {
  const sourceType = fieldRegistry(device, 'DEVICE_STATE').length ? 'DEVICE_STATE' : 'TELEMETRY';
  const field = fieldRegistry(device, sourceType)[0];
  return { type: 'PREDICATE', sourceType, sourceDeviceId: Number(device.id), field: field.field, operator: field.kind === 'enum' ? 'EQ' : 'GTE', value: field.values?.[0] ?? 0 };
}
function replaceAt(tree: ConditionNode, path: Path, replacement: ConditionNode): ConditionNode {
  if (!path.length) return replacement;
  const [index, ...rest] = path;
  if (tree.type === 'NOT') return { ...tree, child: replaceAt(tree.child, rest, replacement) };
  if (tree.type === 'PREDICATE') return tree;
  return { ...tree, children: tree.children.map((child, current) => current === index ? replaceAt(child, rest, replacement) : child) };
}

export function ConditionTreeBuilder({ value, onChange, devices, disabled }: { value: ConditionNode | null; onChange: (value: ConditionNode | null) => void; devices: Device[]; disabled?: boolean }) {
  const [expandedSummary, setExpandedSummary] = useState(false);
  const eligible = devices.filter((device) => fieldRegistry(device, 'DEVICE_STATE').length || fieldRegistry(device, 'TELEMETRY').length);
  const canReplace = (path: Path, node: ConditionNode) => { try { serializeConditionTree(value ? replaceAt(value, path, node) : node); return true; } catch { return false; } };
  const replace = (path: Path, node: ConditionNode) => { if (canReplace(path, node)) onChange(value ? replaceAt(value, path, node) : node); };
  const initial = eligible[0] ? predicateFor(eligible[0]) : null;
  const summary = conditionSummary(value, (id) => devices.find((device) => Number(device.id) === id)?.name);
  const metrics = value ? measureConditionTree(value) : null;
  return <section className={styles.card}>
    <div className={styles.between}><div><h2>Set Conditions</h2><p className={styles.subtitle}>Define when this automation should run. All conditions must be met unless otherwise specified.</p></div>{value && <details className={styles.menu}><summary aria-label="Condition tree options"><MoreVertical size={18} /></summary><div className={styles.menuContent}><button type="button" onClick={() => onChange(null)}>Remove all conditions</button></div></details>}</div>
    {value ? <div className={styles.tree}><NodeEditor node={value} path={[]} root devices={eligible} disabled={disabled} canReplace={canReplace} replace={replace} onRemove={() => onChange(null)} /></div> : <div className={styles.empty}><WizardIcon field="conditions" /><h3 style={{ marginTop: 12 }}>No additional conditions</h3><p className={styles.subtitle}>Your automation can run whenever its trigger occurs.</p><div className={styles.addRow} style={{ justifyContent: 'center', marginBottom: 0 }}><button type="button" className={styles.smallButton} disabled={disabled || !initial} onClick={() => initial && onChange(initial)}><Plus />Add condition</button><button type="button" className={styles.smallButton} disabled={disabled || !initial} onClick={() => initial && onChange({ type: 'AND', children: [initial, { ...initial }] })}><Plus />Add group</button></div></div>}
    <div className={styles.summary}><WizardIcon field="conditions" /><div className={styles.summaryText}><strong>Condition Summary</strong><p>{value ? `If ${summary}.` : 'No additional conditions. The trigger determines when this automation runs.'}</p>{expandedSummary && metrics && <p>{metrics.nodes} nodes · {metrics.depth} levels · checked only when the trigger occurs.</p>}</div><button type="button" className={styles.smallButton} aria-expanded={expandedSummary} onClick={() => setExpandedSummary(!expandedSummary)}><FileText />{expandedSummary ? 'Hide explanation' : 'View as natural language'}</button></div>
  </section>;
}

type NodeProps = { node: ConditionNode; path: Path; root?: boolean; devices: Device[]; disabled?: boolean; canReplace: (path: Path, node: ConditionNode) => boolean; replace: (path: Path, node: ConditionNode) => void; onRemove: () => void };
function NodeEditor({ node, path, root, devices, disabled, canReplace, replace, onRemove }: NodeProps) {
  const [collapsed, setCollapsed] = useState(false);
  if (node.type === 'PREDICATE') return <PredicateEditor node={node} devices={devices} disabled={disabled} onChange={(next) => replace(path, next)} onRemove={onRemove} canWrap={canReplace(path, { type: 'NOT', child: node })} onWrap={() => replace(path, { type: 'NOT', child: node })} />;
  const children = node.type === 'NOT' ? [node.child] : node.children;
  const first = devices[0] ? predicateFor(devices[0]) : null;
  const add = (group: boolean): ConditionNode | null => first && node.type !== 'NOT' ? { ...node, children: [...node.children, group ? { type: 'OR', children: [first, { ...first }] } : first] } : null;
  const addedPredicate = add(false); const addedGroup = add(true);
  const changeOperator = (type: 'AND' | 'OR' | 'NOT'): ConditionNode => {
    if (type === node.type) return node;
    if (type === 'NOT') return { type, child: node };
    if (node.type === 'NOT') return node.child.type === 'AND' || node.child.type === 'OR' ? { ...node.child, type } : { type, children: [node.child, { ...node.child }] };
    return { ...node, type };
  };
  return <div className={`${styles.group} ${root ? '' : styles.nested}`}>
    <div className={styles.groupHead}><div className={styles.groupLabel}>{!root && <button type="button" aria-label="Toggle condition group" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}><ChevronDown size={14} style={{ transform: collapsed ? 'rotate(-90deg)' : undefined }} /></button>}<span className={styles.pill}>{root ? node.type === 'AND' ? 'ALL' : node.type === 'OR' ? 'ANY' : 'NOT' : node.type}</span><span>{node.type === 'AND' ? 'conditions must be true' : node.type === 'OR' ? 'any condition must be true' : 'condition must not be true'}</span></div><div className={styles.row} style={{ gap: 12 }}><div className={styles.segments}>{(['AND', 'OR', 'NOT'] as const).map((type) => <button key={type} type="button" aria-pressed={type === node.type} aria-label={`Use ${type} operator`} className={type === node.type ? styles.chosen : ''} disabled={disabled || !canReplace(path, changeOperator(type))} onClick={() => replace(path, changeOperator(type))}>{type}</button>)}</div><details className={styles.menu}><summary aria-label="Group options"><MoreVertical size={17} /></summary><div className={styles.menuContent}><button type="button" onClick={onRemove}>Remove group</button></div></details></div></div>
    {!collapsed && <>{children.map((child, index) => <div className={styles.branch} key={index}><NodeEditor node={child} path={[...path, index]} devices={devices} disabled={disabled} canReplace={canReplace} replace={replace} onRemove={() => { if (node.type === 'NOT') { onRemove(); return; } const remaining = node.children.filter((_, current) => current !== index); replace(path, remaining.length === 1 ? remaining[0] : { ...node, children: remaining }); }} /></div>)}{node.type !== 'NOT' && <div className={styles.addRow}><button type="button" className={styles.smallButton} disabled={disabled || !addedPredicate || !canReplace(path, addedPredicate)} onClick={() => addedPredicate && replace(path, addedPredicate)}><Plus />Add condition</button><button type="button" className={styles.smallButton} disabled={disabled || !addedGroup || !canReplace(path, addedGroup)} onClick={() => addedGroup && replace(path, addedGroup)}><Plus />Add group</button></div>}</>}
    {!root && <div className={styles.count}><ChevronDown size={13} />{children.length} {children.length === 1 ? 'condition' : 'conditions'}</div>}
  </div>;
}

function PredicateEditor({ node, devices, disabled, onChange, onRemove, canWrap, onWrap }: { node: ConditionPredicate; devices: Device[]; disabled?: boolean; onChange: (node: ConditionPredicate) => void; onRemove: () => void; canWrap: boolean; onWrap: () => void }) {
  const device = devices.find((item) => Number(item.id) === node.sourceDeviceId);
  const fields = device ? fieldRegistry(device, node.sourceType) : [];
  const field = fields.find((item) => item.field === node.field);
  return <div className={styles.predicate}>
    <WizardIcon field={node.field} />
    <select aria-label="Condition source device" className={styles.control} value={node.sourceDeviceId} disabled={disabled} onChange={(event) => { const next = devices.find((item) => item.id === event.target.value); if (next) onChange(predicateFor(next)); }}>{!device && <option value={node.sourceDeviceId}>Unavailable device</option>}{devices.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
    <select aria-label="Condition field" className={styles.control} value={node.field} disabled={disabled || !field} onChange={(event) => { const next = fields.find((item) => item.field === event.target.value); if (next) onChange({ ...node, field: next.field, operator: operatorsForField(next)[0], value: next.values?.[0] ?? 0 }); }}>{!field && <option value={node.field}>{node.field} — unavailable</option>}{fields.map((item) => <option key={item.field} value={item.field}>{item.label.toLowerCase()}</option>)}</select>
    <select aria-label="Condition operator" className={styles.control} value={node.operator} disabled={disabled || !field} onChange={(event) => onChange({ ...node, operator: event.target.value as RuleComparisonOperator })}>{field && operatorsForField(field).map((operator) => <option key={operator} value={operator}>{conditionOperator(operator)}</option>)}</select>
    <div className={styles.value}>{field?.values ? <select aria-label="Condition value" value={String(node.value)} disabled={disabled} onChange={(event) => onChange({ ...node, value: event.target.value })}>{field.values.map((item) => <option key={item}>{item}</option>)}</select> : <input aria-label="Condition value" type="number" value={String(node.value)} disabled={disabled} onChange={(event) => onChange({ ...node, value: event.target.value === '' ? '' : Number(event.target.value) })} />}{conditionUnit(node.field) && <span>{conditionUnit(node.field)}</span>}</div>
    <details className={styles.menu}><summary aria-label="Condition options"><MoreVertical size={17} /></summary><div className={styles.menuContent}><button type="button" disabled={disabled || !canWrap} onClick={onWrap}>Wrap in NOT</button><button type="button" disabled={disabled} onClick={onRemove}>Remove condition</button></div></details>
  </div>;
}
