'use client';

import { ChevronDown, ChevronUp, GripVertical, Plus, Trash2 } from 'lucide-react';
import { Device } from '@/types/domain';
import { SceneAction } from '@/types/scene';
import { cn } from '@/lib/utils';
import { friendlyActionLabel, friendlyParameterLabel } from './sceneLabels';

const noParameterCommands = new Set(['TURN_ON', 'TURN_OFF', 'OPEN', 'CLOSE', 'LOCK', 'UNLOCK', 'STOP', 'ARM_AWAY', 'ARM_HOME', 'DISARM']);

function parameterKind(capability: string): 'none' | 'range' | 'temperature' | 'text' {
  if (noParameterCommands.has(capability)) return 'none';
  if (capability.includes('BRIGHTNESS') || capability.includes('POSITION') || capability.includes('PERCENT')) return 'range';
  if (capability.includes('TEMPERATURE')) return 'temperature';
  if (capability.includes('MODE') || capability.includes('FAN_SPEED') || capability.includes('COLOR')) return 'text';
  return 'none';
}

function parameterKey(capability: string): string {
  if (capability.includes('BRIGHTNESS')) return 'brightness';
  if (capability.includes('POSITION')) return 'position';
  if (capability.includes('TEMPERATURE')) return 'temperature';
  if (capability.includes('MODE')) return 'mode';
  if (capability.includes('FAN_SPEED')) return 'fanSpeed';
  if (capability.includes('COLOR')) return 'color';
  return 'value';
}

export function supportedCommands(device?: Device): string[] {
  if (!device) return [];
  // The allowed choices returned for each device are the account's
  // permissions contract. When it is
  // present, an empty list is meaningful (for example a read-only sensor),
  // so do not broaden it with technical/read capabilities.
  const commands = device.permissions && Array.isArray(device.permissions.allowedCommands)
    ? device.permissions.allowedCommands
    : device.capabilities ?? [];
  return [...new Set(commands)].filter(Boolean).sort();
}

function displayDevice(deviceId: string, devices: Device[]): Device | undefined { return devices.find((device) => device.id === deviceId); }

export function SceneActionBuilder({ actions, devices, onChange }: { actions: SceneAction[]; devices: Device[]; onChange: (actions: SceneAction[]) => void }) {
  const update = (index: number, partial: Partial<SceneAction>) => onChange(actions.map((action, i) => i === index ? { ...action, ...partial } : action));
  const addAction = () => {
    const first = devices.find((device) => supportedCommands(device).length > 0);
    if (!first) return;
    const command = supportedCommands(first)[0];
    onChange([...actions, { deviceId: first.id, deviceDisplayName: first.name, roomId: first.roomId, capabilityCode: command, parameters: {}, executionOrder: actions.length + 1, enabled: true }]);
  };
  const reorder = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= actions.length) return;
    const next = [...actions];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next.map((action, i) => ({ ...action, executionOrder: i + 1 })));
  };
  const remove = (index: number) => onChange(actions.filter((_action, i) => i !== index).map((action, i) => ({ ...action, executionOrder: i + 1 })));

  return <section className="rounded-[22px] border border-[#E8E9F1] bg-white p-5 shadow-[0_8px_30px_rgba(54,56,104,0.035)]"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-base font-semibold text-[#14162A]">Build your steps</h2><p className="mt-1 text-xs text-[#777B91]">Arrange the moments that make your scene special. Choose a device and what you’d like it to do.</p></div><button type="button" onClick={addAction} disabled={devices.every((device) => supportedCommands(device).length === 0)} className="inline-flex items-center gap-1.5 rounded-xl border border-[#C8C4FF] px-3 py-2 text-xs font-semibold text-[#514AE2] hover:bg-[#F5F4FF] disabled:cursor-not-allowed disabled:opacity-40"><Plus className="h-3.5 w-3.5" />Add a step</button></div>
    <div className="mt-5 space-y-3">{actions.map((action, index) => {
      const device = displayDevice(action.deviceId, devices);
      const commands = supportedCommands(device);
      const kind = parameterKind(action.capabilityCode);
      const key = parameterKey(action.capabilityCode);
      return <div key={`${action.executionOrder}-${action.deviceId}`} className="rounded-2xl border border-[#E8E9F1] bg-[#FCFCFE] p-3"><div className="grid gap-3 xl:grid-cols-[28px_1.1fr_1fr_1fr_auto] xl:items-end"><div className="hidden items-center justify-center text-[#A3A6B6] xl:flex" aria-hidden="true"><GripVertical className="h-4 w-4" /></div><label className="text-[11px] font-semibold text-[#697087]">Device<select aria-label={`Device for step ${index + 1}`} value={action.deviceId} onChange={(event) => { const nextDevice = displayDevice(event.target.value, devices); const nextCommand = supportedCommands(nextDevice)[0] ?? ''; update(index, { deviceId: event.target.value, deviceDisplayName: nextDevice?.name, roomId: nextDevice?.roomId, capabilityCode: nextCommand, parameters: {} }); }} className="mt-1.5 h-10 w-full rounded-xl border border-[#E5E6EF] bg-white px-3 text-xs font-medium text-[#14162A] outline-none focus:border-[#5B54E8]">{devices.map((option) => <option key={option.id} value={option.id} disabled={supportedCommands(option).length === 0}>{option.name}{supportedCommands(option).length === 0 ? ' · view only' : ''}</option>)}</select></label><label className="text-[11px] font-semibold text-[#697087]">What should happen?<select aria-label={`What should happen for step ${index + 1}`} value={action.capabilityCode} onChange={(event) => update(index, { capabilityCode: event.target.value, parameters: {} })} className="mt-1.5 h-10 w-full rounded-xl border border-[#E5E6EF] bg-white px-3 text-xs font-medium text-[#14162A] outline-none focus:border-[#5B54E8]">{commands.map((command) => <option key={command} value={command}>{friendlyActionLabel(command)}</option>)}</select></label><ParameterControl kind={kind} keyName={key} value={action.parameters[key]} onChange={(value) => update(index, { parameters: value === undefined ? {} : { [key]: value } })} /><div className="flex items-center gap-1"><button type="button" aria-label={`Move step ${index + 1} up`} onClick={() => reorder(index, -1)} disabled={index === 0} className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#E8E9F1] text-[#697087] hover:border-[#C8C4FF] hover:text-[#514AE2] disabled:opacity-30"><ChevronUp className="h-4 w-4" /></button><button type="button" aria-label={`Move step ${index + 1} down`} onClick={() => reorder(index, 1)} disabled={index === actions.length - 1} className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#E8E9F1] text-[#697087] hover:border-[#C8C4FF] hover:text-[#514AE2] disabled:opacity-30"><ChevronDown className="h-4 w-4" /></button><button type="button" aria-label={`Remove step ${index + 1}`} onClick={() => remove(index)} className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#F3D6D6] text-[#D74747] hover:bg-[#FFF3F3]"><Trash2 className="h-4 w-4" /></button></div></div><div className="mt-2 flex items-center justify-between border-t border-[#EFF0F5] pt-2"><span className="text-[10px] text-[#8A8EA2]">Step {action.executionOrder}{device?.roomId ? ` · Room ${device.roomId}` : ''}</span><label className="flex items-center gap-2 text-[11px] font-medium text-[#697087]"><input type="checkbox" checked={action.enabled} onChange={(event) => update(index, { enabled: event.target.checked })} className="h-3.5 w-3.5 accent-[#5B54E8]" />Ready to use</label></div></div>;
    })}</div>{actions.length === 0 ? <div className="mt-5 rounded-2xl border border-dashed border-[#DADAF0] bg-[#FBFBFF] px-6 py-10 text-center"><p className="text-sm font-semibold text-[#41465C]">No steps yet</p><p className="mt-1 text-xs text-[#85899B]">Add a step to make this scene ready for your home.</p></div> : null}<p className="mt-4 text-[11px] text-[#85899B]">Steps follow the order shown. Sensors and view-only devices are kept safe.</p></section>;
}

function ParameterControl({ kind, keyName, value, onChange }: { kind: 'none' | 'range' | 'temperature' | 'text'; keyName: string; value: unknown; onChange: (value: unknown) => void }) {
  if (kind === 'none') return <div className="flex h-10 items-center rounded-xl border border-[#E5E6EF] bg-[#F6F6FA] px-3 text-xs text-[#8A8EA2]">No extra setting</div>;
  if (kind === 'text') return <label className="text-[11px] font-semibold text-[#697087]">Setting<input aria-label="Step setting" value={typeof value === 'string' ? value : ''} onChange={(event) => onChange(event.target.value)} placeholder={friendlyParameterLabel(keyName)} className="mt-1.5 h-10 w-full rounded-xl border border-[#E5E6EF] bg-white px-3 text-xs text-[#14162A] outline-none focus:border-[#5B54E8]" /></label>;
  const min = kind === 'temperature' ? -20 : 0;
  const max = kind === 'temperature' ? 50 : 100;
  return <label className="text-[11px] font-semibold text-[#697087]">{friendlyParameterLabel(keyName)}<input aria-label="Step numeric setting" type="number" min={min} max={max} value={typeof value === 'number' ? value : ''} onChange={(event) => onChange(event.target.value === '' ? undefined : Number(event.target.value))} className="mt-1.5 h-10 w-full rounded-xl border border-[#E5E6EF] bg-white px-3 text-xs text-[#14162A] outline-none focus:border-[#5B54E8]" /></label>;
}
