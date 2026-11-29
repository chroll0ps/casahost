/**
 * CASAHOST Owner Mobile — Centralized Capability Adapter
 * 
 * Single source of truth for normalizing backend OwnerDeviceDto capabilities,
 * ranges, and allowed options across All Devices, Device Details, Room Details,
 * Property Quick Controls, and Dashboard.
 * 
 * Grounded in exact database migration V10 & Spring Boot contracts:
 * - AC Temperature: min 16.0, max 30.0, step 1.0 (V10 device_capabilities)
 * - AC Modes: COOL, HEAT, AUTO, FAN (V10 allowed_values_json)
 * - AC Fan Speeds: AUTO, LOW, MEDIUM, HIGH (contract configuration)
 * - Light Brightness: min 0, max 100, step 1 (DeviceExecutionService parameter validation)
 * - Curtain Position: min 0, max 100, step 1 (DeviceExecutionService parameter validation; ZERO STOP)
 * - Door Lock: LOCK, UNLOCK
 */

import { OwnerDeviceDto, DeviceType, parseDevicePayloadRecord } from '../types/device';

export interface NumericRange {
  min: number;
  max: number;
  step: number;
  unit?: string;
}

export interface OptionItem {
  value: string;
  label: string;
}

export interface NormalizedDeviceCapabilities {
  // Power
  hasPower: boolean;
  canTurnOn: boolean;
  canTurnOff: boolean;

  // Temperature / Climate
  hasTemperature: boolean;
  temperatureRange: NumericRange;
  targetTemperature: number | null;
  ambientTemperature: number | null;

  // Mode
  hasMode: boolean;
  currentMode: string | null;
  allowedModes: OptionItem[];

  // Fan Speed
  hasFanSpeed: boolean;
  currentFanSpeed: string | null;
  allowedFanSpeeds: OptionItem[];

  // Light / Brightness
  hasBrightness: boolean;
  brightnessRange: NumericRange;
  currentBrightness: number | null;

  // Curtain
  hasCurtainOpenClose: boolean;
  canOpen: boolean;
  canClose: boolean;
  hasCurtainPosition: boolean;
  positionRange: NumericRange;
  currentPosition: number | null;
  isOpen: boolean | null;

  // Door Lock
  hasLockUnlock: boolean;
  canLock: boolean;
  canUnlock: boolean;
  isLocked: boolean | null;

  // Sensors & Read-Only
  isSensor: boolean;
  isHeating: boolean;

  // Confirmed physical states & Availability
  isOn: boolean;
  isAvailable: boolean;
  statusLabel: string;
  stateSummary: string;
}

export interface OptimisticCapabilityCommand {
  capabilityCode: string;
  parameters?: Record<string, unknown>;
}

/**
 * Creates a display-only capability projection for a pending Owner command.
 * This never writes to device state or the TanStack cache; server-confirmed
 * values remain canonical until a terminal command result is reconciled.
 */
export function applyOptimisticDeviceCapabilities(
  confirmed: NormalizedDeviceCapabilities,
  command: OptimisticCapabilityCommand | readonly OptimisticCapabilityCommand[] | null | undefined,
): NormalizedDeviceCapabilities {
  const commands = Array.isArray(command) ? [...command] : command ? [command] : [];
  if (!commands.length) return confirmed;
  return commands.reduce((current, item) => applyOneOptimisticCapability(current, item), confirmed);
}

function applyOneOptimisticCapability(
  confirmed: NormalizedDeviceCapabilities,
  command: OptimisticCapabilityCommand,
): NormalizedDeviceCapabilities {
  const parameters = command.parameters ?? {};
  let patch: Partial<NormalizedDeviceCapabilities> = {};
  switch (command.capabilityCode) {
    case 'TURN_ON': patch = { isOn: true, stateSummary: 'On' }; break;
    case 'TURN_OFF': patch = { isOn: false, stateSummary: 'Off' }; break;
    case 'LOCK': patch = { isLocked: true }; break;
    case 'UNLOCK': patch = { isLocked: false }; break;
    case 'OPEN': patch = { isOpen: true, currentPosition: 100, isOn: true, stateSummary: '100%' }; break;
    case 'CLOSE': patch = { isOpen: false, currentPosition: 0, isOn: false, stateSummary: '0%' }; break;
    case 'SET_POSITION':
      if (typeof parameters.position === 'number') {
        const position = Math.max(0, Math.min(100, parameters.position));
        patch = { currentPosition: position, isOpen: position > 0, stateSummary: `${position}%` };
      }
      break;
    case 'SET_BRIGHTNESS':
      if (typeof parameters.brightness === 'number') patch = { currentBrightness: Math.max(0, Math.min(100, parameters.brightness)) };
      break;
    case 'SET_TEMPERATURE':
      if (typeof parameters.temperature === 'number') patch = { targetTemperature: parameters.temperature };
      break;
    case 'SET_MODE':
      if (typeof parameters.mode === 'string') patch = { currentMode: parameters.mode.toUpperCase() };
      break;
    case 'SET_FAN_SPEED':
      if (typeof parameters.fanSpeed === 'string') patch = { currentFanSpeed: parameters.fanSpeed.toUpperCase() };
      break;
  }
  return Object.keys(patch).length ? { ...confirmed, ...patch } : confirmed;
}

// Contract-grounded AC baseline defaults from V10 migration
export const CONTRACT_AC_TEMP_RANGE: NumericRange = {
  min: 16.0,
  max: 30.0,
  step: 1.0,
  unit: '°C',
};

export const CONTRACT_AC_MODES: OptionItem[] = [
  { value: 'COOL', label: 'Cool' },
  { value: 'HEAT', label: 'Heat' },
  { value: 'AUTO', label: 'Auto' },
  { value: 'FAN', label: 'Fan' },
];

export const CONTRACT_AC_FAN_SPEEDS: OptionItem[] = [
  { value: 'AUTO', label: 'Auto' },
  { value: 'LOW', label: 'Low' },
  { value: 'MEDIUM', label: 'Medium' },
  { value: 'HIGH', label: 'High' },
];

export const CONTRACT_BRIGHTNESS_RANGE: NumericRange = {
  min: 0,
  max: 100,
  step: 1,
  unit: '%',
};

export const CONTRACT_POSITION_RANGE: NumericRange = {
  min: 0,
  max: 100,
  step: 1,
  unit: '%',
};

function capitalize(str: string): string {
  if (!str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
}

/**
 * Parses raw statePayload JSON safely.
 */
function parseRawState(statePayload?: string | null): Record<string, unknown> {
  return parseDevicePayloadRecord(statePayload, 'state');
}

/**
 * Parses raw latestTelemetry JSON safely.
 */
function parseRawTelemetry(latestTelemetry?: string | null): Record<string, unknown> {
  return parseDevicePayloadRecord(latestTelemetry, 'telemetry');
}

/**
 * Normalizes all device capabilities and current confirmed states into a single,
 * cohesive, type-safe descriptor.
 */
export function normalizeDeviceCapabilities(device: OwnerDeviceDto): NormalizedDeviceCapabilities {
  const allowed = Array.isArray(device.allowedCommands) ? device.allowedCommands : [];
  const canControl = Boolean(device.canControl);
  const isAvailable = device.operationalState === 'ONLINE';

  const rawState = parseRawState(device.statePayload);
  const rawTelemetry = parseRawTelemetry(device.latestTelemetry);

  // Derive Power state
  const rawPower = rawState.isOn ?? rawState.state ?? rawState.power ?? rawState.status;
  const isOn =
    rawPower === true ||
    rawPower === 'ON' ||
    rawPower === 'on' ||
    rawPower === 'OPEN' ||
    rawPower === 'ARMED';

  // Derive Lock state
  const rawLockState = rawState.lockState ?? rawState.locked ?? rawState.state ?? rawState.status;
  const isLocked =
    rawLockState === true || rawLockState === 'LOCKED' || rawLockState === 'locked'
      ? true
      : rawLockState === false || rawLockState === 'UNLOCKED' || rawLockState === 'unlocked'
      ? false
      : typeof rawPower === 'boolean'
      ? !rawPower
      : null;

  // Derive Numeric values
  const targetTemperature =
    typeof rawState.temperature === 'number' && Number.isFinite(rawState.temperature)
      ? rawState.temperature
      : typeof rawState.targetTemperature === 'number' && Number.isFinite(rawState.targetTemperature)
      ? rawState.targetTemperature
      : typeof rawTelemetry.targetTemperature === 'number' && Number.isFinite(rawTelemetry.targetTemperature)
      ? rawTelemetry.targetTemperature
      : null;

  const ambientTemperature =
    typeof rawTelemetry.ambientTemperature === 'number' && Number.isFinite(rawTelemetry.ambientTemperature)
      ? rawTelemetry.ambientTemperature
      : typeof rawTelemetry.temperature === 'number' && Number.isFinite(rawTelemetry.temperature)
      ? rawTelemetry.temperature
      : null;

  const currentBrightness =
    typeof rawState.brightness === 'number' && Number.isFinite(rawState.brightness)
      ? Math.max(0, Math.min(100, Math.round(rawState.brightness)))
      : null;

  const currentPosition =
    typeof rawState.position === 'number' && Number.isFinite(rawState.position)
      ? Math.max(0, Math.min(100, Math.round(rawState.position)))
      : null;

  const isCurtain = device.deviceType === 'CURTAIN';
  const isOpen = isCurtain
    ? currentPosition != null
      ? currentPosition > 0
      : typeof rawState.isOpen === 'boolean'
      ? rawState.isOpen
      : typeof rawState.isOn === 'boolean'
      ? rawState.isOn
      : null
    : (rawState.isOpen as boolean | null) ?? null;

  // Derive Mode and Fan Speed
  const currentMode =
    typeof rawState.mode === 'string' && rawState.mode.trim()
      ? rawState.mode.toUpperCase()
      : null;

  const currentFanSpeed =
    typeof rawState.fanSpeed === 'string' && rawState.fanSpeed.trim()
      ? rawState.fanSpeed.toUpperCase()
      : null;

  // Capabilities
  const canTurnOn = canControl && allowed.includes('TURN_ON');
  const canTurnOff = canControl && allowed.includes('TURN_OFF');
  const hasPower = canTurnOn || canTurnOff;

  const hasTemperature = canControl && allowed.includes('SET_TEMPERATURE');
  const hasMode = canControl && allowed.includes('SET_MODE');
  const hasFanSpeed = canControl && allowed.includes('SET_FAN_SPEED');

  const hasBrightness = canControl && allowed.includes('SET_BRIGHTNESS');

  const canOpen = canControl && allowed.includes('OPEN');
  const canClose = canControl && allowed.includes('CLOSE');
  const hasCurtainOpenClose = canOpen || canClose;
  const hasCurtainPosition = canControl && allowed.includes('SET_POSITION');

  const canLock = canControl && allowed.includes('LOCK');
  const canUnlock = canControl && allowed.includes('UNLOCK');
  const hasLockUnlock = canLock || canUnlock;

  const sensorTypes: DeviceType[] = [
    'TEMPERATURE_SENSOR',
    'GAS_SENSOR',
    'SMOKE_SENSOR',
    'PRESENCE_SENSOR',
    'ENERGY_METER',
    'SENSOR',
  ];
  const isSensor = sensorTypes.includes(device.deviceType);
  const isHeating = device.deviceType === 'HEATING';

  // Status label
  const statusLabel = !isAvailable ? 'Unavailable' : 'Available';

  // State summary
  let stateSummary = '—';
  if (!isAvailable) {
    stateSummary = 'Unavailable';
  } else if (device.deviceType === 'AIR_CONDITIONER' || device.deviceType === 'HVAC') {
    if (!isOn) {
      stateSummary = 'Off';
    } else {
      const parts: string[] = [];
      if (targetTemperature != null) parts.push(`${targetTemperature}°C`);
      if (currentMode) parts.push(capitalize(currentMode));
      stateSummary = parts.length > 0 ? parts.join(' • ') : 'On';
    }
  } else if (device.deviceType === 'LIGHT') {
    if (isOn) {
      stateSummary = currentBrightness != null ? `${currentBrightness}%` : 'On';
    } else {
      stateSummary = 'Off';
    }
  } else if (device.deviceType === 'CURTAIN') {
    if (currentPosition != null) {
      stateSummary = `${currentPosition}%`;
    } else {
      stateSummary = isOpen === true ? 'Open' : isOpen === false ? 'Closed' : isOn ? 'Open' : 'Closed';
    }
  } else if (device.deviceType === 'DOOR_LOCK' || device.deviceType === 'LOCK') {
    stateSummary = isLocked ? 'Locked' : 'Unlocked';
  } else if (device.deviceType === 'TEMPERATURE_SENSOR') {
    stateSummary = ambientTemperature != null ? `${ambientTemperature}°C` : 'Available';
  } else if (device.deviceType === 'GAS_SENSOR' || device.deviceType === 'SMOKE_SENSOR') {
    const isAlarm = rawTelemetry.gasAlarm === true || rawState.gasAlarm === true || rawTelemetry.smokeAlarm === true;
    if (isAlarm) {
      stateSummary = 'Hazard Detected';
    } else if (rawTelemetry.gasPpm != null) {
      stateSummary = `${rawTelemetry.gasPpm} PPM`;
    } else if (rawTelemetry.gasLevelPercent != null || rawState.gasLevelPercent != null) {
      stateSummary = `${rawTelemetry.gasLevelPercent ?? rawState.gasLevelPercent}%`;
    } else if (isAvailable) {
      stateSummary = 'Normal';
    } else {
      stateSummary = 'Unavailable';
    }
  } else if (device.deviceType === 'HEATING') {
    stateSummary = isOn ? (targetTemperature != null ? `${targetTemperature}°C` : 'On') : 'Off';
  } else {
    stateSummary = isOn ? 'On' : 'Off';
  }

  return {
    hasPower,
    canTurnOn,
    canTurnOff,
    hasTemperature,
    temperatureRange: CONTRACT_AC_TEMP_RANGE,
    targetTemperature,
    ambientTemperature,
    hasMode,
    currentMode,
    allowedModes: CONTRACT_AC_MODES,
    hasFanSpeed,
    currentFanSpeed,
    allowedFanSpeeds: CONTRACT_AC_FAN_SPEEDS,
    hasBrightness,
    brightnessRange: CONTRACT_BRIGHTNESS_RANGE,
    currentBrightness,
    hasCurtainOpenClose,
    canOpen,
    canClose,
    hasCurtainPosition,
    positionRange: CONTRACT_POSITION_RANGE,
    currentPosition,
    isOpen,
    hasLockUnlock,
    canLock,
    canUnlock,
    isLocked,
    isSensor,
    isHeating,
    isOn,
    isAvailable,
    statusLabel,
    stateSummary,
  };
}
