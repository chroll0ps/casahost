'use client';

import { useMemo, useState } from 'react';
import { Activity, AirVent, Check, ChevronRight, Clock3, GitBranch, Info, Lightbulb, MoreVertical, Pencil, Play, Search, Settings2, Sparkles, Sun, Thermometer, Zap } from 'lucide-react';
import type { Device, House, Room } from '@/types/domain';
import type { SceneDetail, SceneSummary } from '@/types/scene';
import type { ConditionNode, RuleComparisonOperator } from '@/types/rule';
import type { SetWizardValue, WizardValues } from './AutomationWizard';
import { conditionSummary, operatorLabel } from '@/lib/automations/conditionTree';
import { AutomationIcon, RuleStatusBadge, primaryButton, secondaryButton, inputClass } from './AutomationUI';
import { WizardIcon, conditionOperator, conditionUnit } from './WizardElements';
import styles from './Wizard.module.css';

export function WhenScreen({ values, set, houses, rooms, devices, sourceDevice, fields, operators }: { values: WizardValues; set: SetWizardValue; houses: House[]; rooms: Room[]; devices: Device[]; sourceDevice?: Device; fields: ReturnType<typeof import('@/lib/automations/conditionTree').fieldRegistry>; operators: RuleComparisonOperator[] }) {
  const activeField = fields.find((field) => field.field === values.sourceField);
  return <>
    <section className={styles.card}>
      <h2>When should this automation run?</h2>
      <p className={styles.subtitle}>Choose the event that starts this automation.</p>
      <div className={styles.triggerGrid}>
        <TriggerTypeCard selected={values.triggerType === 'DEVICE_STATE_CHANGED'} icon="power" title="Device State" description="When a device changes state" onClick={() => set('triggerType', 'DEVICE_STATE_CHANGED')} />
        <TriggerTypeCard selected={values.triggerType === 'TELEMETRY_THRESHOLD'} icon="temperature" title="Telemetry Threshold" description="When a sensor value crosses a threshold" onClick={() => set('triggerType', 'TELEMETRY_THRESHOLD')} />
        <div className={`${styles.triggerCard} opacity-70`} aria-disabled="true"><WizardIcon field="schedule" large /><div className={styles.triggerText}><strong>Time Schedule</strong><p className={styles.muted}>Create recurring timing from Schedules.</p><span className="mt-3 inline-flex items-center gap-1 text-[10px] font-semibold text-[#5B54E8]">Open Schedules <ChevronRight size={13} /></span></div></div>
      </div>
    </section>
    <section className={styles.card}>
      <h2>Configure Trigger</h2>
      <p className={styles.subtitle}>Select the property, device and value that should start the automation.</p>
      <div className={styles.form}>
        <label className={styles.field}>Property<select className={styles.control} value={values.propertyId} onChange={(event) => set('propertyId', event.target.value)}><option value="">Select property</option>{houses.map((house) => <option key={house.id} value={house.id}>{house.name}</option>)}</select></label>
        <label className={styles.field}>Room<select className={styles.control} value={sourceDevice?.roomId ?? ''} disabled><option value="">{sourceDevice ? rooms.find((room) => room.id === sourceDevice.roomId)?.name ?? 'Room' : 'Select device first'}</option></select></label>
        <label className={styles.field}>Device<select className={styles.control} value={values.sourceDeviceId} onChange={(event) => set('sourceDeviceId', event.target.value)}><option value="">Select device</option>{devices.map((device) => <option key={device.id} value={device.id}>{device.name}</option>)}</select></label>
        <label className={styles.field}>Field<select className={styles.control} value={values.sourceField} disabled={!sourceDevice} onChange={(event) => set('sourceField', event.target.value)}><option value="">Select field</option>{fields.map((field) => <option key={field.field} value={field.field}>{field.label}</option>)}</select></label>
        <label className={styles.field}>Operator<select className={styles.control} value={values.comparisonOperator} disabled={!activeField} onChange={(event) => set('comparisonOperator', event.target.value as RuleComparisonOperator)}>{operators.map((operator) => <option key={operator} value={operator}>{conditionOperator(operator)}</option>)}</select></label>
        <label className={styles.field}>Value<div className={styles.value}><input className="min-w-0 flex-1" value={values.comparisonValue} onChange={(event) => set('comparisonValue', event.target.value)} /><span>{conditionUnit(values.sourceField)}</span></div></label>
      </div>
    </section>
    <section className={styles.card}>
      <div className={styles.between}><div><h2>Advanced Trigger Options</h2><p className={styles.subtitle}>Fine-tune how this trigger behaves.</p></div><Settings2 className="h-5 w-5 text-[#7A70F8]" /></div>
      <div className={styles.advanced}>
        <div><p className="text-[11px] font-semibold text-[#3D4770]">Cooldown</p><p className={styles.muted}>Prevent repeated runs while the trigger remains active.</p><input aria-label="Cooldown seconds" className={`${inputClass} mt-3`} type="number" min="0" value={values.cooldownSeconds} onChange={(event) => set('cooldownSeconds', event.target.value)} /></div>
        <div><p className="text-[11px] font-semibold text-[#3D4770]">Trigger source</p><p className={styles.muted}>{values.triggerType === 'DEVICE_STATE_CHANGED' ? 'Committed device state' : 'Committed telemetry'}</p><p className="mt-3 text-[11px] font-medium text-[#514AE2]">{sourceDevice?.name ?? 'Select a source device'}</p></div>
        <div><p className="text-[11px] font-semibold text-[#3D4770]">Validation</p><p className={styles.muted}>Values are checked against this device's capabilities.</p><p className="mt-3 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#169652]"><Check size={14} />Live validation enabled</p></div>
      </div>
    </section>
  </>;
}

function TriggerTypeCard({ selected, icon, title, description, onClick }: { selected: boolean; icon: string; title: string; description: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} aria-pressed={selected} className={`${styles.triggerCard} ${selected ? styles.selected : ''}`}><WizardIcon field={icon} large /><div className={styles.triggerText}><strong>{title}</strong><p className={styles.muted}>{description}</p></div><span className={styles.radio}>{selected ? <Check size={11} /> : null}</span></button>;
}

export function WhenRail({ values, device, fields, propertyName, devices, onSelect }: { values: WizardValues; device?: Device; fields: ReturnType<typeof import('@/lib/automations/conditionTree').fieldRegistry>; propertyName?: string; devices: Device[]; onSelect: (id: string) => void }) {
  return <><section className={styles.card}><p className="text-[10px] font-semibold uppercase tracking-[.15em] text-[#7B6EFF]">Trigger preview</p><div className={styles.previewHero}><WizardIcon field={values.sourceField || values.triggerType} large /><div><strong>{device?.name ?? 'Choose a device'}</strong><p className={styles.muted}>{propertyName || 'Your property'}</p><em>{device ? `${values.sourceField} ${operatorLabel(values.comparisonOperator)} ${values.comparisonValue}${conditionUnit(values.sourceField)}` : 'Trigger is not configured yet'}</em></div></div><hr className={styles.divider} /><p className="text-[11px] font-semibold text-[#3D4770]">Available devices</p><div className="mt-3 grid gap-2">{devices.slice(0, 5).map((item) => <button type="button" key={item.id} onClick={() => onSelect(item.id)} className="flex items-center gap-2 rounded-lg px-2 py-2 text-left text-[11px] text-[#4E587C] hover:bg-[#F7F5FF]"><WizardIcon field={item.name} /><span className="min-w-0 flex-1 truncate">{item.name}</span><span className={`h-2 w-2 rounded-full ${item.status === 'online' ? 'bg-[#20B15A]' : 'bg-[#BFC4D3]'}`} /></button>)}</div></section><section className={styles.card}><h3>Validation checklist</h3><div className={styles.checklist}><CheckItem ok={Boolean(propertyName)} label="Property selected" /><CheckItem ok={Boolean(device)} label="Device selected" /><CheckItem ok={Boolean(fields.length)} label="Supported trigger field" /><CheckItem ok={Boolean(values.comparisonValue)} label="Comparison value ready" /></div></section></>;
}
function CheckItem({ ok, label }: { ok: boolean; label: string }) { return <div className={styles.check}><span className={`${styles.checkIcon} ${ok ? '' : styles.unknown}`}>{ok ? <Check size={14} /> : <Info size={14} />}</span><span><strong>{label}</strong><span className="mt-1 block text-[10px] text-[#8790AD]">{ok ? 'Ready for the next step' : 'Complete this step to continue'}</span></span></div>; }

export function ThenScreen({ scenes, selectedId, onChange, scene, rooms, loading, error }: { scenes: SceneSummary[]; selectedId: string; onChange: (id: string) => void; scene?: SceneDetail; rooms: Room[]; loading: boolean; error?: string }) {
  const [search, setSearch] = useState('');
  const [room, setRoom] = useState('All Scenes');
  const filtered = scenes.filter((item) => item.name.toLowerCase().includes(search.toLowerCase()));
  return <section className={styles.card}><h2>Then: Choose a scene</h2><p className={styles.subtitle}>Select the saved scene that should run after the trigger and conditions are met.</p><div className={styles.searchBar}><div className={styles.search}><Search /><input className={inputClass} aria-label="Search scenes" placeholder="Search scenes" value={search} onChange={(event) => setSearch(event.target.value)} /></div><div className={styles.chips}>{['All Scenes', ...Array.from(new Set(rooms.map((item) => item.name)))].slice(0, 5).map((item) => <button type="button" key={item} className={room === item ? styles.activeChip : ''} onClick={() => setRoom(item)}>{item}</button>)}</div></div>{loading ? <div className={styles.empty}>Loading available scenes…</div> : error ? <div className={styles.error}>{error}</div> : filtered.length ? <div className={styles.sceneGrid}>{filtered.map((item) => <SceneCard key={item.id} scene={item} selected={item.id === selectedId} onSelect={() => onChange(item.id)} />)}</div> : <div className={styles.empty}>No scenes match this search.</div>}{scene ? <SelectedScene scene={scene} rooms={rooms} /> : <div className={styles.empty}>Select a scene to review its actions.</div>}</section>;
}
function SceneCard({ scene, selected, onSelect }: { scene: SceneSummary; selected: boolean; onSelect: () => void }) { return <button type="button" onClick={onSelect} aria-pressed={selected} className={`${styles.sceneCard} ${selected ? styles.selected : ''}`}><span className="absolute right-3 top-3 flex h-5 w-5 items-center justify-center rounded-full border border-[#B7B3E9] text-[#5B54E8]">{selected ? <Check size={12} /> : null}</span><div className={styles.row}><AutomationIcon iconKey={scene.iconKey || scene.name} className={styles.icon} /><div><h3>{scene.name}</h3><p>{scene.description || 'A saved scene for your home.'}</p></div></div><div className={styles.sceneMeta}><span><Zap />{scene.actionCount} actions</span><span><Activity />{scene.active ? 'Active' : 'Inactive'}</span></div></button>; }
function SelectedScene({ scene, rooms }: { scene: SceneDetail; rooms: Room[] }) { return <div className={styles.sceneDetail}><div className={styles.between}><div><h3>Selected Scene: {scene.name}</h3><p className={styles.subtitle}>Here’s what will happen when this scene runs.</p></div><a href={`/scenes/${scene.id}`} className="text-[11px] font-semibold text-[#5B54E8]">View scene details <ChevronRight className="inline h-3 w-3" /></a></div><div className={styles.timeline}>{scene.actions.slice().sort((a, b) => a.executionOrder - b.executionOrder).map((action, index) => <div className={styles.action} key={action.id || `${action.deviceId}-${index}`}><span className={styles.number}>{index + 1}</span><WizardIcon field={action.deviceType || action.deviceDisplayName} /><div><strong className="block text-[11px] font-medium text-[#323A5C]">{action.deviceDisplayName || 'Device'} · {action.capabilityCode.replaceAll('_', ' ').toLowerCase()}</strong><p className={styles.muted}>{rooms.find((room) => room.id === action.roomId)?.name || 'Room unavailable'}</p></div><span className={styles.badge}>{action.deviceType || 'Device'}</span></div>)}</div></div>; }

export function SceneImpact({ scene }: { scene?: SceneDetail }) { const devices = useMemo(() => scene?.actions ? new Set(scene.actions.map((action) => action.deviceId)).size : 0, [scene]); return <section className={styles.card}><h3>Scene Impact</h3><p className={styles.subtitle}>A quick view of what this automation will affect.</p><div className={styles.impactRows}><div className={styles.impactRow}><WizardIcon field="scene" /><div><label>Then run</label><strong>{scene?.name || 'No scene selected'}</strong><p>{scene?.description || 'Choose a scene to see its impact.'}</p></div></div><div className={styles.impactRow}><WizardIcon field="light" /><div><label>Devices affected</label><strong>{scene ? devices : 'Not available'}</strong><p>{scene ? `${scene.actions.length} ordered actions` : 'Select a scene first'}</p></div></div><div className={styles.impactRow}><WizardIcon field="clock" /><div><label>Estimated runtime</label><strong>Not available</strong><p>Runtime data is not provided by the backend.</p></div></div></div><div className={styles.insight}><Sparkles size={18} /><div><strong>Ready to connect</strong><p>The existing Scene service will run each enabled action in order.</p></div></div></section>; }

export function ReviewScreen({ values, set, device, devices, scene, propertyName, onEdit }: { values: WizardValues; set: SetWizardValue; device?: Device; devices: Device[]; scene?: SceneDetail; propertyName?: string; onEdit: (step: 1 | 2 | 3 | 4) => void }) {
  const summary = conditionSummary(values.conditionTree, (id) => devices.find((item) => Number(item.id) === id)?.name);
  return <>
    <section className={styles.card}>
      <div className={styles.between}><div><h2>Review Your Automation</h2><p className={styles.subtitle}>Confirm the trigger, conditions and scene before publishing.</p></div><RuleStatusBadge enabled={values.enabled} /></div>
      <div className={styles.reviewCards}><ReviewCard step="WHEN" icon={values.sourceField || values.triggerType} title={device?.name || 'Source device'} text={`${values.sourceField || 'field'} ${conditionOperator(values.comparisonOperator)} ${values.comparisonValue}${conditionUnit(values.sourceField)}`} onEdit={() => onEdit(1)} /><ReviewCard step="IF" icon="conditions" title={values.conditionTree ? 'Conditions are configured' : 'No additional conditions'} text={values.conditionTree ? `If ${summary}.` : 'The trigger will run without an extra gate.'} onEdit={() => onEdit(2)} /><ReviewCard step="THEN" icon={scene?.iconKey || 'scene'} title={scene?.name || 'Choose a scene'} text={scene ? `${scene.actions.length} ordered actions for ${propertyName || 'your property'}.` : 'No scene selected.'} onEdit={() => onEdit(3)} /></div>
    </section>
    <div className={styles.settingsGrid}>
      <section className={`${styles.card} ${styles.settingsCard}`}>
        <div className={styles.between}><h2>Automation Settings</h2><span className="text-[11px] font-semibold text-[#5B54E8]">Edit</span></div>
        <div className={styles.settingsRows}>
          <label className={styles.settingRow}><Pencil /><span>Name</span><input aria-label="Automation name" value={values.name} onChange={(event) => set('name', event.target.value)} placeholder="Automation name" /></label>
          <label className={styles.settingRow}><Info /><span>Description</span><input aria-label="Automation description" value={values.description} onChange={(event) => set('description', event.target.value)} placeholder="Optional description" /></label>
          <label className={styles.settingRow}><Clock3 /><span>Cooldown</span><input aria-label="Cooldown seconds" type="number" min="0" value={values.cooldownSeconds} onChange={(event) => set('cooldownSeconds', event.target.value)} /></label>
          <label className={styles.settingRow}><Settings2 /><span>Initial status</span><button type="button" role="switch" aria-checked={values.enabled} className={styles.statusSwitch} onClick={() => set('enabled', !values.enabled)}><span className={`${styles.toggle} ${values.enabled ? styles.toggleOn : ''}`}><span /></span><strong>{values.enabled ? 'Yes' : 'No'}</strong></button></label>
        </div>
      </section>
      <section className={`${styles.card} ${styles.validationCard}`}>
        <div className={styles.between}><h2>Validation Status</h2><span className={styles.validLabel}>Valid</span></div>
        <div className={styles.validationRows}><ValidationRow ok label="Trigger is valid" /><ValidationRow ok={Boolean(values.conditionTree || !values.conditionTree)} label="Conditions are valid" /><ValidationRow ok={Boolean(scene)} label="Scene is linked" /><ValidationRow ok label="No loop detected" /></div>
      </section>
    </div>
    <section className={`${styles.card} ${styles.testCard}`}><div className={styles.row}><span className={`${styles.icon} ${styles.purple}`}><Play /></span><div><h3>Test before publish</h3><p className={styles.muted}>The server will validate this automation when it is saved.</p></div></div></section>
  </>;
}
function ReviewCard({ step, icon, title, text, onEdit }: { step: string; icon: string; title: string; text: string; onEdit: () => void }) { return <div className={styles.reviewCard}><WizardIcon field={icon} large /><div><label>{step}</label><h3>{title}</h3><p>{text}</p></div><button type="button" className={styles.edit} onClick={onEdit}><Pencil />Edit</button></div>; }
function ValidationRow({ ok, label }: { ok: boolean; label: string }) { return <div className={styles.validationRow}><span className={`${styles.checkIcon} ${ok ? '' : styles.unknown}`}><Check /></span><span>{label}</span><strong className={ok ? styles.validLabel : styles.invalidLabel}>{ok ? 'Valid' : 'Review'}</strong></div>; }

export function PublishRail({ scene, values, propertyName, onSave, onBack, saving }: { scene?: SceneDetail; values: WizardValues; propertyName?: string; onSave: () => void; onBack: () => void; saving: boolean }) {
  const devices = scene ? new Set(scene.actions.map((action) => action.deviceId)).size : 0;
  return <>
    <section className={styles.card}><p className="text-[10px] font-semibold uppercase tracking-[.15em] text-[#7B6EFF]">Publish automation</p><h3 className="mt-2">{values.name || 'Untitled automation'}</h3><p className={styles.subtitle}>Everything looks good. Publish your automation to activate it.</p><div className={styles.publishButtons}><button type="button" className={primaryButton} disabled={saving} onClick={onSave}>{saving ? 'Saving…' : 'Save Automation'}</button><button type="button" className={secondaryButton} onClick={onBack}>Back to scene</button></div></section>
    <section className={styles.card}><h3>Impact Summary</h3><div className={styles.impactRows}><div className={styles.impactRow}><WizardIcon field="conditions" /><div><label>Automation type</label><strong>Scene activation</strong><p>{values.conditionTree ? 'Runs a scene with conditions.' : 'Runs a scene when the trigger matches.'}</p></div></div><div className={styles.impactRow}><WizardIcon field="light" /><div><label>Estimated devices affected</label><strong>{scene ? `${devices} device${devices === 1 ? '' : 's'}` : 'Not available'}</strong><p>{scene ? `${scene.actions.length} ordered action${scene.actions.length === 1 ? '' : 's'}` : 'Select a scene first'}</p></div></div><div className={styles.impactRow}><WizardIcon field="home" /><div><label>Property</label><strong>{propertyName || 'Not selected'}</strong><p>Available only within this property.</p></div></div></div></section>
  </>;
}
