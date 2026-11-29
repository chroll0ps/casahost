'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { LampDesk, LockKeyhole, Minus, MoreHorizontal, Plus, Radio, Snowflake, Wind } from 'lucide-react';
import { useDeviceCommand } from '@/hooks/useDeviceCommand';
import { OwnerToggle } from '@/components/owner/OwnerUI';
import { cn } from '@/lib/utils';
import type { Device } from '@/types/domain';

type NumericRange = { min: number; max: number; step?: number };

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function numberValue(value: unknown): number | undefined {
  const object = record(value);
  if (object?.value !== undefined) return numberValue(object.value);
  if (object?.reading !== undefined) return numberValue(object.reading);
  if (object?.measurement !== undefined) return numberValue(object.measurement);
  if (object?.current !== undefined) return numberValue(object.current);
  return typeof value === 'number' && Number.isFinite(value) ? value : typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : undefined;
}

function textValue(value: unknown): string | undefined {
  const object = record(value);
  if (object?.value !== undefined) return textValue(object.value);
  if (object?.reading !== undefined) return textValue(object.reading);
  if (object?.measurement !== undefined) return textValue(object.measurement);
  if (object?.current !== undefined) return textValue(object.current);
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function booleanSensorValue(value: unknown, label: string): string | undefined {
  if (typeof value !== 'boolean') return undefined;
  if (label === 'Gas status' || label === 'Smoke') return value ? 'Detected' : 'Normal';
  if (label === 'Presence') return value ? 'Detected' : 'Clear';
  return value ? 'On' : 'Off';
}

function valueSources(properties: Record<string, unknown>) {
  return [
    properties,
    record(properties.state),
    record(properties.telemetry),
    record(properties.readings),
    record(properties.measurements),
  ].filter((source): source is Record<string, unknown> => Boolean(source));
}

function rangeFrom(properties: Record<string, unknown>, keys: string[]): NumericRange | undefined {
  const nestedContainers = [record(properties.capabilities), record(properties.configuration)].filter((value): value is Record<string, unknown> => Boolean(value));
  const sources = [properties, ...nestedContainers];
  for (const key of keys) {
    for (const source of sources) {
      const item = record(source[key]);
      if (item) {
        const min = numberValue(item.min);
        const max = numberValue(item.max);
        if (min !== undefined && max !== undefined && max > min) return { min, max, step: numberValue(item.step) };
      }
    }
  }
  for (const source of sources) {
    for (const key of keys) {
      const min = numberValue(source[`${key}Min`]);
      const max = numberValue(source[`${key}Max`]);
      if (min !== undefined && max !== undefined && max > min) return { min, max, step: numberValue(source[`${key}Step`]) };
    }
  }
  return undefined;
}

function optionsFrom(properties: Record<string, unknown>, keys: string[]): string[] | undefined {
  for (const key of keys) {
    const value = properties[key] ?? record(properties.capabilities)?.[key] ?? record(properties.configuration)?.[key];
    if (Array.isArray(value)) {
      const options = value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
      if (options.length) return [...new Set(options)];
    }
  }
  return undefined;
}

export function confirmedNumber(device: Device, keys: string[]): number | undefined {
  for (const key of keys) {
    for (const source of valueSources(device.properties)) {
      const value = numberValue(source[key]);
      if (value !== undefined) return value;
    }
  }
  return undefined;
}

export function confirmedText(device: Device, keys: string[]): string | undefined {
  for (const key of keys) {
    for (const source of valueSources(device.properties)) {
      const value = textValue(source[key]);
      if (value !== undefined) return value;
    }
  }
  return undefined;
}

export function confirmedPower(device: Device): boolean | undefined {
  for (const source of valueSources(device.properties)) {
    const value = source.power ?? source.powerState ?? source.locked ?? source.state;
    const booleanValue = typeof value === 'boolean' ? value : typeof value === 'string' && ['ON', 'OPEN', 'UNLOCKED', 'TRUE'].includes(value.toUpperCase()) ? true : typeof value === 'string' && ['OFF', 'CLOSED', 'LOCKED', 'FALSE'].includes(value.toUpperCase()) ? false : undefined;
    if (booleanValue !== undefined) return booleanValue;
  }
  return undefined;
}

export type ConfirmedSensorReading = { label: string; value: string };

const sensorReadingDefinitions = [
  { keys: ['temperature', 'ambientTemperature', 'currentTemperature', 'temp'], label: 'Temperature', suffix: '°' },
  { keys: ['humidity', 'relativeHumidity', 'humidityPercent', 'relative_humidity', 'humidityValue', 'rh'], label: 'Humidity', suffix: '%' },
  { keys: ['gasLevelPercent', 'gas_level_percent'], label: 'Gas level', suffix: '%' },
  { keys: ['gasLevel', 'gas', 'gasConcentration', 'gasLevelPpm', 'gasConcentrationPpm', 'gasReading'], label: 'Gas level', suffix: '' },
  { keys: ['gasDetected'], label: 'Gas status', suffix: '' },
  { keys: ['co2', 'co2Ppm'], label: 'CO₂', suffix: ' ppm' },
  { keys: ['motion', 'presence', 'occupancy', 'motionDetected', 'presenceDetected'], label: 'Presence', suffix: '' },
  { keys: ['smoke', 'smokeLevel', 'smokeDetected'], label: 'Smoke', suffix: '' },
  { keys: ['reading', 'value'], label: 'Reading', suffix: '' },
] as const;

export function confirmedSensorReadings(device: Device): ConfirmedSensorReading[] {
  const readings: ConfirmedSensorReading[] = [];
  for (const definition of sensorReadingDefinitions) {
    for (const key of definition.keys) {
      let value: string | undefined;
      for (const source of valueSources(device.properties)) {
        const raw = source[key];
        if (raw === undefined || raw === null) continue;
        const numeric = numberValue(raw);
        const textual = textValue(raw);
        const suffix = key.toLowerCase().includes('ppm') ? ' ppm' : definition.suffix;
        const candidate = numeric !== undefined ? `${numeric}${suffix}` : textual ?? booleanSensorValue(raw, definition.label);
        if (candidate) { value = candidate; break; }
      }
      if (!value) continue;
      readings.push({ label: definition.label, value });
      break;
    }
  }
  return readings;
}

const capabilityLabels: Record<string, string> = {
  TURN_ON: 'Power', TURN_OFF: 'Power', SET_TEMPERATURE: 'Temperature', SET_MODE: 'Mode', SET_FAN_SPEED: 'Fan speed', SET_BRIGHTNESS: 'Brightness', SET_POSITION: 'Position', SET_COLOR: 'Color', SET_SWING: 'Swing', SET_ECO_MODE: 'Eco mode', OPEN: 'Open', CLOSE: 'Close', STOP: 'Stop', LOCK: 'Lock', UNLOCK: 'Unlock', READ_TEMPERATURE: 'Temperature', READ_HUMIDITY: 'Humidity', READ_GAS: 'Gas level', READ_PRESENCE: 'Presence', READ_SMOKE: 'Smoke', READ_POWER: 'Power', ARM_AWAY: 'Arm away', ARM_HOME: 'Arm home', DISARM: 'Disarm',
};

export function confirmedCapabilityLabels(device: Device): string[] {
  const values = [...(device.capabilities ?? []), ...(device.permissions?.allowedCommands ?? [])];
  return [...new Set(values.map((value) => capabilityLabels[value] ?? value.toLowerCase().replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase())))];
}

// These are the server's device-command contract bounds. The owner device
// response exposes the permitted command and current value, but not the
// capability metadata itself, so we keep these stable protocol bounds in the
// renderer rather than hiding a command that the backend explicitly allows.
const contractTemperatureRange: NumericRange = { min: 16, max: 30, step: 1 };
const contractBrightnessRange: NumericRange = { min: 0, max: 100, step: 1 };
const contractPositionRange: NumericRange = { min: 0, max: 100, step: 1 };
const contractModeOptions = ['COOL', 'HEAT', 'AUTO', 'FAN'];
const contractFanOptions = ['AUTO', 'LOW', 'MEDIUM', 'HIGH'];

const commandAliases: Record<string, string[]> = {
  TURN_ON: ['TURN_ON', 'POWER', 'ON'], TURN_OFF: ['TURN_OFF', 'POWER', 'OFF'],
  SET_TEMPERATURE: ['SET_TEMPERATURE', 'TEMPERATURE', 'SETPOINT', 'TARGET_TEMPERATURE'],
  SET_MODE: ['SET_MODE', 'MODE', 'HVAC_MODE'], SET_FAN_SPEED: ['SET_FAN_SPEED', 'FAN', 'FAN_SPEED'],
  SET_BRIGHTNESS: ['SET_BRIGHTNESS', 'BRIGHTNESS', 'DIMMER'], SET_POSITION: ['SET_POSITION', 'POSITION'],
  OPEN: ['OPEN', 'OPEN_CLOSE', 'CURTAIN'], CLOSE: ['CLOSE', 'OPEN_CLOSE', 'CURTAIN'], STOP: ['STOP', 'PAUSE'],
  LOCK: ['LOCK', 'LOCK_UNLOCK'], UNLOCK: ['UNLOCK', 'LOCK_UNLOCK'],
};

function allowed(device: Device, command: string) {
  const available = new Set([...(device.permissions?.allowedCommands ?? []), ...(device.capabilities ?? [])].map((value) => value.toUpperCase()));
  return (commandAliases[command] ?? [command]).some((alias) => available.has(alias));
}

function ReadOnlyCapabilitySummary({ device }: { device: Device }) {
  const readings = confirmedSensorReadings(device);
  const capabilities = confirmedCapabilityLabels(device);
  // Confirmed readings are the primary sensor surface. Capability metadata is
  // useful only when the device has not reported a value yet; showing both at
  // once makes a sensor look like a list of features instead of a live device.
  return readings.length ? <span className="flex min-w-0 flex-wrap items-center gap-1.5" aria-label={`${device.name} readings`}>
    {readings.slice(0, 5).map((reading) => <span key={reading.label} className="inline-flex h-6 items-center gap-1.5 rounded-md border border-[var(--owner-border)] bg-[var(--owner-surface)] px-2 text-[8px] font-semibold text-[var(--owner-text-secondary)]"><span>{reading.label}</span><strong className="text-[var(--owner-text)]">{reading.value}</strong></span>)}
  </span> : device.type === 'sensor' ? <span className="text-[9px] text-[var(--owner-text-muted)]">Current reading unavailable</span> : capabilities.length ? <span className="flex min-w-0 flex-wrap items-center gap-1.5" aria-label={`${device.name} capabilities`}>
    {capabilities.slice(0, 5).map((item) => <span key={item} className="inline-flex h-6 items-center rounded-md border border-[var(--owner-border)] bg-[var(--owner-surface)] px-2 text-[8px] font-semibold text-[var(--owner-text-secondary)]">{item}</span>)}
  </span> : <span className="text-[9px] text-[var(--owner-text-muted)]">No device capabilities reported</span>;
}

export type DeviceQuickControl = {
  id: 'power' | 'temperature' | 'mode' | 'fan' | 'brightness' | 'position' | 'openClose' | 'lockUnlock';
  label: string;
  command: string;
};

export function getDeviceQuickControls(device: Device): DeviceQuickControl[] {
  if (device.status !== 'online' || device.permissions?.canControl !== true) return [];
  const properties = device.properties;
  const temperature = confirmedNumber(device, ['targetTemperature', 'targetTemp']);
  const brightness = confirmedNumber(device, ['brightness', 'brightnessLevel']);
  const position = confirmedNumber(device, ['position', 'curtainPosition']);
  const mode = confirmedText(device, ['mode']);
  const fan = confirmedText(device, ['fan', 'fanSpeed']);
  const temperatureRange = rangeFrom(properties, ['targetTemperatureRange', 'temperatureRange']) ?? (device.type === 'hvac' && allowed(device, 'SET_TEMPERATURE') ? contractTemperatureRange : undefined);
  const brightnessRange = rangeFrom(properties, ['brightnessRange', 'lightLevelRange']) ?? (device.type === 'lighting' && allowed(device, 'SET_BRIGHTNESS') ? contractBrightnessRange : undefined);
  const positionRange = rangeFrom(properties, ['positionRange', 'curtainPositionRange']) ?? (device.type === 'curtain' && allowed(device, 'SET_POSITION') ? contractPositionRange : undefined);
  const modes = optionsFrom(properties, ['modeOptions', 'modes', 'allowedModes']) ?? (device.type === 'hvac' && allowed(device, 'SET_MODE') ? contractModeOptions : undefined);
  const fans = optionsFrom(properties, ['fanOptions', 'fanSpeeds', 'allowedFanSpeeds']) ?? (device.type === 'hvac' && allowed(device, 'SET_FAN_SPEED') ? contractFanOptions : undefined);
  const controls: DeviceQuickControl[] = [];
  if (device.type === 'hvac') {
    if (allowed(device, 'TURN_ON') || allowed(device, 'TURN_OFF')) controls.push({ id: 'power', label: 'Power', command: 'TURN_ON' });
    if (allowed(device, 'SET_TEMPERATURE') && temperature !== undefined && temperatureRange) controls.push({ id: 'temperature', label: 'Temperature', command: 'SET_TEMPERATURE' });
    if (allowed(device, 'SET_MODE') && mode && modes) controls.push({ id: 'mode', label: 'Mode', command: 'SET_MODE' });
    if (allowed(device, 'SET_FAN_SPEED') && fan && fans) controls.push({ id: 'fan', label: 'Fan speed', command: 'SET_FAN_SPEED' });
  } else if (device.type === 'lighting') {
    if (allowed(device, 'TURN_ON') || allowed(device, 'TURN_OFF')) controls.push({ id: 'power', label: 'Power', command: 'TURN_ON' });
    if (allowed(device, 'SET_BRIGHTNESS') && brightness !== undefined && brightnessRange) controls.push({ id: 'brightness', label: 'Brightness', command: 'SET_BRIGHTNESS' });
  } else if (device.type === 'curtain') {
    if (allowed(device, 'OPEN') || allowed(device, 'CLOSE')) controls.push({ id: 'openClose', label: 'Open / Close', command: 'OPEN' });
    if (allowed(device, 'SET_POSITION') && position !== undefined && positionRange) controls.push({ id: 'position', label: 'Position', command: 'SET_POSITION' });
  } else if (device.type === 'smart_lock') {
    if (allowed(device, 'LOCK') || allowed(device, 'UNLOCK')) controls.push({ id: 'lockUnlock', label: 'Lock / Unlock', command: 'LOCK' });
  }
  return controls;
}

export function hasRenderableDeviceControls(device: Device) {
  return getDeviceQuickControls(device).length > 0;
}

function label(value: string | number | undefined, suffix = '') { return value === undefined ? '—' : `${value}${suffix}`; }

function PendingLabel({ visible }: { visible: boolean }) {
  return visible ? <span aria-live="polite" className="sr-only">Updating…</span> : null;
}

export function confirmedStateLabel(device: Device): string {
  const temperature = confirmedNumber(device, ['targetTemperature', 'targetTemp']);
  const position = confirmedNumber(device, ['position', 'curtainPosition']);
  const mode = confirmedText(device, ['mode']);
  if (device.type === 'lighting') {
    const power = confirmedPower(device);
    return power === undefined ? 'State unavailable' : power ? 'On' : 'Off';
  }
  if (device.type === 'hvac') return [temperature !== undefined ? `${temperature}°` : undefined, mode].filter(Boolean).join(' · ') || 'State unavailable';
  if (device.type === 'curtain') return position !== undefined ? `${position}% open` : 'Position unavailable';
  if (device.type === 'smart_lock') {
    const power = confirmedPower(device);
    return power === undefined ? 'State unavailable' : power ? 'Unlocked' : 'Locked';
  }
  const readings = confirmedSensorReadings(device);
  return readings.length ? readings.slice(0, 2).map((reading) => `${reading.label} ${reading.value}`).join(' · ') : 'Current reading unavailable';
}

function ActionButton({ deviceId, deviceName, command, confirmationKey, children, payload, disabled, spacious = false }: { deviceId: string; deviceName?: string; command: string; confirmationKey?: string | number | boolean | null; children: React.ReactNode; payload?: Record<string, unknown>; disabled?: boolean; spacious?: boolean }) {
  const mutation = useDeviceCommand({ deviceId, deviceName, command: command as never, confirmationKey });
  return <span className="inline-flex items-center gap-1"><button type="button" disabled={disabled || mutation.isLoading} onClick={() => mutation.execute(payload)} className={cn('inline-flex items-center justify-center border border-[var(--owner-border)] bg-[var(--owner-surface)] font-semibold text-[var(--owner-text-secondary)] shadow-[0_1px_2px_rgba(30,32,68,.035)] transition hover:border-[var(--owner-accent-border)] hover:bg-[var(--owner-primary-soft)] hover:text-[var(--owner-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--owner-primary)] disabled:cursor-not-allowed disabled:opacity-50', spacious ? 'h-9 rounded-lg px-3 text-[10px]' : 'h-7 rounded-md px-2 text-[9px]')}>{children}</button><PendingLabel visible={mutation.isLoading} /></span>;
}

function GroupedActionButtons({ device, actions, confirmationKey, disabled = false, spacious = false }: { device: Device; actions: { command: string; label: string }[]; confirmationKey?: string | number | boolean | null; disabled?: boolean; spacious?: boolean }) {
  // These rare fallback buttons use separate fixed-command hooks. Keep them
  // disabled while either is pending; the unified toggle path below supports
  // latest-intent queuing through one hook.
  const first = useDeviceCommand({ deviceId: device.id, deviceName: device.name, command: (actions[0]?.command ?? 'OPEN') as never, confirmationKey });
  const second = useDeviceCommand({ deviceId: device.id, deviceName: device.name, command: (actions[1]?.command ?? actions[0]?.command ?? 'CLOSE') as never, confirmationKey });
  const busy = first.isLoading || second.isLoading;
  const mutations = [first, second];
  return <span className="inline-flex items-center gap-1">{actions.map((action, index) => <button key={action.command} type="button" disabled={disabled || busy} onClick={() => mutations[index].execute()} className={cn('inline-flex items-center justify-center border border-[var(--owner-border)] bg-[var(--owner-surface)] font-semibold text-[var(--owner-text-secondary)] shadow-[0_1px_2px_rgba(30,32,68,.035)] transition hover:border-[var(--owner-accent-border)] hover:bg-[var(--owner-primary-soft)] hover:text-[var(--owner-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--owner-primary)] disabled:cursor-not-allowed disabled:opacity-50', spacious ? 'h-9 rounded-lg px-3 text-[10px]' : 'h-7 rounded-md px-2 text-[9px]')}>{action.label}</button>)}<PendingLabel visible={busy} /></span>;
}

function CurtainActionControl({ device, position, disabled = false }: { device: Device; position?: number; disabled?: boolean }) {
  const openAllowed = allowed(device, 'OPEN');
  const closeAllowed = allowed(device, 'CLOSE');
  const mutation = useDeviceCommand({ deviceId: device.id, deviceName: device.name, command: 'OPEN' as never, confirmationKey: position });
  const busy = mutation.isLoading;
  const confirmedOpen = mutation.isLoading && mutation.optimisticCommand
    ? mutation.optimisticCommand.command === 'OPEN'
      : position !== undefined ? position > 0 : confirmedPower(device);
  if (openAllowed && closeAllowed && confirmedOpen !== undefined) {
    return <span className="inline-flex items-center gap-1"><OwnerToggle aria-label={`${device.name} open or close`} checked={confirmedOpen === true} disabled={disabled} onCheckedChange={() => mutation.execute({}, confirmedOpen ? 'CLOSE' as never : 'OPEN' as never)} className="device-toggle" /><PendingLabel visible={busy} /></span>;
  }
  return <GroupedActionButtons device={device} actions={[...(openAllowed ? [{ command: 'OPEN', label: 'Open' }] : []), ...(closeAllowed ? [{ command: 'CLOSE', label: 'Close' }] : [])]} confirmationKey={position} disabled={disabled} />;
}

function CompactSlider({ device, command, payloadKey, value, range, unit, disabled = false, spacious = false }: { device: Device; command: string; payloadKey: string; value: number; range: NumericRange; unit?: string; disabled?: boolean; spacious?: boolean }) {
  const mutation = useDeviceCommand({ deviceId: device.id, deviceName: device.name, command: command as never, confirmationKey: value });
  const step = range.step ?? 1;
  const [draft, setDraft] = useState(value);
  useEffect(() => { if (!mutation.isLoading) setDraft(value); }, [value, mutation.isLoading]);
  const lastCommittedRef = useRef<number | null>(null);
  const commit = () => {
    if (disabled || lastCommittedRef.current === draft) return;
    lastCommittedRef.current = draft;
    mutation.execute({ [payloadKey]: draft });
  };
  const progress = ((Math.min(range.max, Math.max(range.min, draft)) - range.min) / (range.max - range.min)) * 100;
  return <div className={cn('flex items-center gap-2', spacious ? 'min-w-[155px]' : 'min-w-[140px]')} aria-busy={mutation.isLoading}><input aria-label={`${device.name} ${command}`} type="range" min={range.min} max={range.max} step={step} value={Math.min(range.max, Math.max(range.min, draft))} onChange={(event) => setDraft(Number(event.target.value))} onPointerUp={commit} onBlur={commit} onKeyUp={(event) => { if (event.key === 'Enter') commit(); }} disabled={disabled} className="owner-device-slider w-full" style={{ '--owner-slider-progress': `${progress}%` } as React.CSSProperties} /><span className={cn('min-w-[40px] text-right font-semibold tabular-nums text-[var(--owner-text-secondary)]', spacious ? 'text-[10px]' : 'text-[9px]')}>{label(draft, unit ? ` ${unit}` : '')}</span><PendingLabel visible={mutation.isLoading} /></div>;
}

function CompactCounter({ device, value, range, disabled = false, spacious = false }: { device: Device; value: number; range: NumericRange; disabled?: boolean; spacious?: boolean }) {
  const mutation = useDeviceCommand({ deviceId: device.id, deviceName: device.name, command: 'SET_TEMPERATURE' as never, confirmationKey: value });
  const step = range.step ?? 1;
  const optimisticTemperature = mutation.optimisticCommand?.command === 'SET_TEMPERATURE' && typeof mutation.optimisticCommand.payload.temperature === 'number'
    ? mutation.optimisticCommand.payload.temperature : value;
  const update = (next: number) => { if (!disabled) mutation.execute({ temperature: Math.min(range.max, Math.max(range.min, next)) }); };
  return <span className={cn('inline-flex items-center gap-1')} aria-busy={mutation.isLoading}><span className={cn('inline-flex items-center overflow-hidden border border-[var(--owner-border)] bg-[var(--owner-surface)] shadow-[0_1px_2px_rgba(30,32,68,.035)]', spacious ? 'h-9 rounded-lg' : 'h-7 rounded-md')}><button type="button" aria-label="Lower target" disabled={disabled || optimisticTemperature <= range.min} onClick={() => update(optimisticTemperature - step)} className={cn('grid h-full place-items-center border-r border-[var(--owner-border-subtle)] text-[var(--owner-text-muted)] transition hover:bg-[var(--owner-primary-soft)] hover:text-[var(--owner-primary)] focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--owner-primary)] disabled:opacity-40', spacious ? 'w-8' : 'w-6')}><Minus size={spacious ? 13 : 11} /></button><span className={cn('text-center font-semibold tabular-nums tracking-[-.02em] text-[var(--owner-text)]', spacious ? 'min-w-[48px] text-xs' : 'min-w-[38px] text-[9px]')}>{optimisticTemperature}°</span><button type="button" aria-label="Raise target" disabled={disabled || optimisticTemperature >= range.max} onClick={() => update(optimisticTemperature + step)} className={cn('grid h-full place-items-center border-l border-[var(--owner-border-subtle)] text-[var(--owner-text-muted)] transition hover:bg-[var(--owner-primary-soft)] hover:text-[var(--owner-primary)] focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--owner-primary)] disabled:opacity-40', spacious ? 'w-8' : 'w-6')}><Plus size={spacious ? 13 : 11} /></button></span><PendingLabel visible={mutation.isLoading} /></span>;
}

function SelectControl({ device, command, value, options, label: ariaLabel, disabled = false, spacious = false }: { device: Device; command: string; value?: string; options: string[]; label: string; disabled?: boolean; spacious?: boolean }) {
  const mutation = useDeviceCommand({ deviceId: device.id, deviceName: device.name, command: command as never, confirmationKey: value });
  const payloadKey = command === 'SET_MODE' ? 'mode' : 'fanSpeed';
  const optimistic = mutation.optimisticCommand?.command === command && typeof mutation.optimisticCommand.payload[payloadKey] === 'string'
    ? mutation.optimisticCommand.payload[payloadKey] as string : value ?? '';
  return <span className={cn('inline-flex items-center gap-1', spacious ? 'h-9' : 'h-7')} aria-busy={mutation.isLoading}><select aria-label={ariaLabel} value={optimistic} disabled={disabled} onChange={(event) => mutation.execute({ [payloadKey]: event.target.value })} className={cn('border border-[var(--owner-border)] bg-[var(--owner-surface)] font-semibold uppercase tracking-[.025em] text-[var(--owner-text-secondary)] shadow-[0_1px_2px_rgba(30,32,68,.035)] outline-none transition hover:border-[var(--owner-accent-border)] focus:border-[var(--owner-primary)] focus:ring-2 focus:ring-[var(--owner-primary-soft)] disabled:cursor-not-allowed disabled:opacity-50', spacious ? 'h-9 max-w-[118px] rounded-lg px-2.5 text-[10px]' : 'h-7 max-w-[92px] rounded-md px-1.5 text-[9px]')}><option value="" disabled>{command === 'SET_MODE' ? 'Mode' : 'Fan'}</option>{options.map((option) => <option key={option} value={option}>{option}</option>)}</select><PendingLabel visible={mutation.isLoading} /></span>;
}

function PowerControl({ device, disabled = false }: { device: Device; disabled?: boolean }) {
  const power = confirmedPower(device);
  const mutation = useDeviceCommand({ deviceId: device.id, deviceName: device.name, command: 'TURN_ON' as never, confirmationKey: power });
  const optimisticPower = mutation.optimisticCommand
    ? mutation.optimisticCommand.command === 'TURN_ON'
    : power === true;
  const command = power === true && allowed(device, 'TURN_OFF') ? 'TURN_OFF' : power === false && allowed(device, 'TURN_ON') ? 'TURN_ON' : undefined;
  if (command) return <span className="inline-flex items-center gap-1" aria-busy={mutation.isLoading}><OwnerToggle aria-label={`${device.name} power`} checked={optimisticPower} disabled={disabled || !device.permissions?.canControl} onCheckedChange={() => mutation.execute({}, optimisticPower ? 'TURN_OFF' as never : 'TURN_ON' as never)} className="device-toggle" /><PendingLabel visible={mutation.isLoading} /></span>;
  return <div className="flex gap-1">{allowed(device, 'TURN_ON') && <ActionButton deviceId={device.id} deviceName={device.name} command="TURN_ON" disabled={disabled || power === true}>On</ActionButton>}{allowed(device, 'TURN_OFF') && <ActionButton deviceId={device.id} deviceName={device.name} command="TURN_OFF" disabled={disabled || power === false}>Off</ActionButton>}</div>;
}

export function QuickControlMenu({ device, selectedControlId, onSelect, detailsHref, showControls = true }: { device: Device; selectedControlId?: DeviceQuickControl['id']; onSelect?: (id: DeviceQuickControl['id']) => void; detailsHref?: string; showControls?: boolean }) {
  const controls = showControls ? getDeviceQuickControls(device) : [];
  if (!controls.length) return detailsHref ? <Link href={detailsHref} aria-label="Open in All Devices" className="grid h-7 w-7 place-items-center rounded-md text-[var(--owner-text-muted)] hover:bg-[var(--owner-primary-soft)] hover:text-[var(--owner-primary)]"><MoreHorizontal size={14} /></Link> : null;
  return <DropdownMenu.Root><DropdownMenu.Trigger asChild><button type="button" aria-label="Quick control" className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-[var(--owner-text-muted)] hover:bg-[var(--owner-primary-soft)] hover:text-[var(--owner-primary)]"><MoreHorizontal size={14} /></button></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content align="end" sideOffset={6} collisionPadding={10} className="owner-menu min-w-[170px]"><DropdownMenu.Label className="px-3 py-1.5 text-[9px] font-semibold uppercase tracking-[.12em] text-[var(--owner-text-muted)]">Quick control</DropdownMenu.Label>{controls.map((control) => <DropdownMenu.Item key={control.id} onSelect={() => onSelect?.(control.id)} className="owner-menu-item justify-between"><span>{control.label}</span>{selectedControlId === control.id ? <span aria-label="Selected">✓</span> : null}</DropdownMenu.Item>)}{controls.length && detailsHref ? <DropdownMenu.Separator className="my-1 h-px bg-[var(--owner-border)]" /> : null}{detailsHref ? <DropdownMenu.Item asChild className="owner-menu-item"><Link href={detailsHref}>Open in All Devices</Link></DropdownMenu.Item> : null}</DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>;
}

export function FlagshipDeviceControls({ device, compact = false, showState = !compact, showPicker = true, renderAll = false, renderAllLayout = 'row', excludePrimary = false, ariaLabel, selectedControlId: controlledSelection, onSelectedControlChange }: { device: Device; compact?: boolean; showState?: boolean; showPicker?: boolean; renderAll?: boolean; renderAllLayout?: 'row' | 'card'; excludePrimary?: boolean; ariaLabel?: string; selectedControlId?: DeviceQuickControl['id']; onSelectedControlChange?: (id: DeviceQuickControl['id']) => void }) {
  const properties = device.properties;
  const temperatureRange = rangeFrom(properties, ['targetTemperatureRange', 'temperatureRange']) ?? (device.type === 'hvac' && allowed(device, 'SET_TEMPERATURE') ? contractTemperatureRange : undefined);
  const brightnessRange = rangeFrom(properties, ['brightnessRange', 'lightLevelRange']) ?? (device.type === 'lighting' && allowed(device, 'SET_BRIGHTNESS') ? contractBrightnessRange : undefined);
  const positionRange = rangeFrom(properties, ['positionRange', 'curtainPositionRange']) ?? (device.type === 'curtain' && allowed(device, 'SET_POSITION') ? contractPositionRange : undefined);
  const modes = optionsFrom(properties, ['modeOptions', 'modes', 'allowedModes']) ?? (device.type === 'hvac' && allowed(device, 'SET_MODE') ? contractModeOptions : undefined);
  const fans = optionsFrom(properties, ['fanOptions', 'fanSpeeds', 'allowedFanSpeeds']) ?? (device.type === 'hvac' && allowed(device, 'SET_FAN_SPEED') ? contractFanOptions : undefined);
  const temperature = confirmedNumber(device, ['targetTemperature', 'targetTemp']);
  const brightness = confirmedNumber(device, ['brightness', 'brightnessLevel']);
  const position = confirmedNumber(device, ['position', 'curtainPosition']);
  const mode = confirmedText(device, ['mode']);
  const fan = confirmedText(device, ['fan', 'fanSpeed']);
  const quickControls = useMemo(() => getDeviceQuickControls(device), [device]);
  const offline = device.status !== 'online';
  const spacious = renderAllLayout === 'card';
  const [localSelection, setLocalSelection] = useState<DeviceQuickControl['id'] | undefined>(quickControls[0]?.id);
  const selectedControlId = controlledSelection ?? localSelection;
  const setSelectedControlId = (id: DeviceQuickControl['id']) => { setLocalSelection(id); onSelectedControlChange?.(id); };
  useEffect(() => {
    if (!quickControls.some((control) => control.id === selectedControlId)) setLocalSelection(quickControls[0]?.id);
  }, [quickControls, selectedControlId]);
  const controls = useMemo(() => {
    const items: Record<string, React.ReactNode> = {};
    if (device.type === 'lighting') {
      if (allowed(device, 'TURN_ON') || allowed(device, 'TURN_OFF')) items.power = <PowerControl key="power" device={device} disabled={offline} />;
      if (allowed(device, 'SET_BRIGHTNESS') && brightness !== undefined && brightnessRange) items.brightness = <CompactSlider key="brightness" device={device} command="SET_BRIGHTNESS" payloadKey="brightness" value={brightness} range={brightnessRange} disabled={offline} spacious={spacious} />;
    } else if (device.type === 'hvac') {
      if (allowed(device, 'TURN_ON') || allowed(device, 'TURN_OFF')) items.power = <PowerControl key="power" device={device} disabled={offline} />;
      if (allowed(device, 'SET_TEMPERATURE') && temperature !== undefined && temperatureRange) items.temperature = <CompactCounter key="temperature" device={device} value={temperature} range={temperatureRange} disabled={offline} spacious={spacious} />;
      if (allowed(device, 'SET_MODE') && mode && modes) items.mode = <SelectControl key="mode" device={device} command="SET_MODE" value={mode} options={modes} label={`${device.name} mode`} disabled={offline} spacious={spacious} />;
      if (allowed(device, 'SET_FAN_SPEED') && fan && fans) items.fan = <SelectControl key="fan" device={device} command="SET_FAN_SPEED" value={fan} options={fans} label={`${device.name} fan`} disabled={offline} spacious={spacious} />;
    } else if (device.type === 'curtain') {
      if (allowed(device, 'SET_POSITION') && position !== undefined && positionRange) items.position = <CompactSlider key="position" device={device} command="SET_POSITION" payloadKey="position" value={position} range={positionRange} unit="%" disabled={offline} spacious={spacious} />;
      if (allowed(device, 'OPEN') || allowed(device, 'CLOSE')) items.openClose = <CurtainActionControl key="openClose" device={device} position={position} disabled={offline} />;
    } else if (device.type === 'smart_lock') {
      if (allowed(device, 'LOCK') || allowed(device, 'UNLOCK')) items.lockUnlock = <GroupedActionButtons key="lockUnlock" device={device} actions={[...(allowed(device, 'LOCK') ? [{ command: 'LOCK', label: 'Lock' }] : []), ...(allowed(device, 'UNLOCK') ? [{ command: 'UNLOCK', label: 'Unlock' }] : [])]} confirmationKey={confirmedPower(device)} disabled={offline} spacious={spacious} />;
    }
    return items;
  }, [brightness, brightnessRange, device, fan, fans, mode, modes, offline, position, positionRange, spacious, temperature, temperatureRange]);

  const selectedControl = selectedControlId ? controls[selectedControlId] : undefined;
  const allControls = quickControls.filter((control, index) => !(excludePrimary && index === 0)).map((control) => controls[control.id]).filter(Boolean);
  const renderAllRootClass = renderAll ? renderAllLayout === 'card' ? 'min-h-7 h-auto flex-wrap' : 'h-7 flex-nowrap overflow-x-auto overflow-y-hidden' : compact ? 'h-7 flex-nowrap' : 'rounded-lg border border-[var(--owner-border)] bg-[var(--owner-surface-secondary)] p-2';
  return <div id={`device-control-${device.id}`} aria-label={ariaLabel ?? `Controls for ${device.name}`} tabIndex={-1} className={cn('flex min-w-0 items-center gap-2', renderAllRootClass)}>{showState ? <span className="shrink-0 text-[9px] font-semibold text-[var(--owner-text-secondary)]">{confirmedStateLabel(device)}</span> : null}{renderAll ? allControls.length ? <span className={cn('flex min-w-0 flex-1 items-center gap-1.5', renderAllLayout === 'card' ? 'flex-wrap' : 'flex-nowrap')}>{allControls}</span> : <span className="min-w-0 flex-1"><ReadOnlyCapabilitySummary device={device} /></span> : selectedControl ? <span className="flex min-w-0 flex-1 items-center gap-1.5">{selectedControl}</span> : <span className="flex-1 text-[9px] text-[var(--owner-text-muted)]">{device.permissions?.canControl ? 'No direct controls' : 'View only'}</span>}{showPicker && quickControls.length > 1 ? <QuickControlMenu device={device} selectedControlId={selectedControlId} onSelect={setSelectedControlId} /> : null}</div>;
}

export function QuickControlCard({ device, compact = false }: { device: Device; detailsHref?: string; compact?: boolean }) {
  const quickControls = getDeviceQuickControls(device);
  const hasSecondaryControls = quickControls.length > 1 || quickControls.length === 0;
  const Icon = device.type === 'hvac' ? Snowflake : device.type === 'lighting' ? LampDesk : device.type === 'curtain' ? Wind : device.type === 'smart_lock' ? LockKeyhole : Radio;
  return <article aria-label={`Controls for ${device.name}`} className={cn('flex min-w-0 flex-col overflow-hidden rounded-xl border border-[var(--owner-border)] bg-[var(--owner-surface)] shadow-[var(--owner-shadow-card)]', compact ? 'p-2.5' : 'p-3.5')}><div className="flex min-h-0 items-start gap-2.5"><span className={cn('grid shrink-0 place-items-center rounded-lg bg-[var(--owner-primary-soft)] text-[var(--owner-primary)]', compact ? 'h-7 w-7' : 'h-8 w-8')}><Icon className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} /></span><div className="min-w-0 flex-1"><p className={cn('truncate font-semibold text-[var(--owner-text)]', compact ? 'text-[10px]' : 'text-xs')}>{device.name}</p><p className="mt-1 truncate text-[10px] text-[var(--owner-text-muted)]">{confirmedStateLabel(device)}</p></div><span className="shrink-0"><FlagshipDeviceControls device={device} compact showState={false} showPicker={false} ariaLabel={`${device.name} primary control`} selectedControlId={quickControls[0]?.id} /></span></div>{hasSecondaryControls ? <div className="mt-3 flex min-w-0 shrink-0 items-center overflow-visible rounded-lg border border-[var(--owner-border-subtle)] bg-[var(--owner-surface-secondary)] px-2.5 py-2"><FlagshipDeviceControls device={device} compact showState={false} showPicker={false} renderAll renderAllLayout="card" excludePrimary ariaLabel={`${device.name} additional controls`} /></div> : null}</article>;
}
