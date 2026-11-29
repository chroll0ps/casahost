/**
 * CASAHOST Owner Mobile — Device Domain Types
 * 
 * Strict reflection of Spring Boot:
 * com.casahost.backend.devices.dto.OwnerDeviceResponse
 */

export type DeviceType =
  | 'LIGHT'
  | 'THERMOSTAT'
  | 'HVAC'
  | 'AIR_CONDITIONER'
  | 'LOCK'
  | 'DOOR_LOCK'
  | 'CURTAIN'
  | 'HEATING'
  | 'TEMPERATURE_SENSOR'
  | 'PRESENCE_SENSOR'
  | 'GAS_SENSOR'
  | 'SMOKE_SENSOR'
  | 'ENERGY_METER'
  | 'VALVE'
  | 'SENSOR'
  | 'SWITCH'
  | 'OUTLET'
  | 'GATEWAY'
  | 'OTHER';


export type ConfigurationStatus =
  | 'DISCOVERED'
  | 'PAIRING'
  | 'CONFIGURED'
  | 'ERROR'
  | 'UNPAIRED';

export interface OwnerDeviceDto {
  id: number;
  deviceKey: string;
  displayName: string;
  deviceType: DeviceType;
  propertyId: number;
  propertyName?: string;
  roomId?: number | null;
  roomName?: string | null;
  configurationStatus: ConfigurationStatus;
  operationalState: string; // 'ONLINE' | 'OFFLINE' | 'DEGRADED' | 'UNREACHABLE'
  technicalCapabilities: string[];
  canView: boolean;
  canControl: boolean;
  allowedCommands: string[];
  statePayload?: string | null;
  latestTelemetry?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface ParsedDeviceState {
  isOn: boolean;
  isOpen?: boolean | null;
  isLocked?: boolean | null;
  brightness?: number | null;
  targetTemperature?: number | null;
  position?: number | null;
  mode?: string | null;
  fanSpeed?: string | null;
  gasLevelPercent?: number | null;
  gasPpm?: number | null;
  gasAlarm?: boolean | null;
  updatedAt?: string | null;
  timestamp?: string | null;
}

export interface ParsedDeviceTelemetry {
  ambientTemperature?: number | null;
  targetTemperature?: number | null;
  humidity?: number | null;
  batteryLevel?: number | null;
  signalRssi?: number | null;
  gasDetected?: boolean | null;
  motionDetected?: boolean | null;
  presenceDetected?: boolean | null;
  gasAlarm?: boolean | null;
  smokeAlarm?: boolean | null;
  gasPpm?: number | null;
  presence?: boolean | null;
  gasLevelPercent?: number | null;
  recordedAt?: string | null;
  updatedAt?: string | null;
  timestamp?: string | null;
}

type DevicePayloadRecord = Record<string, unknown>;

function isPayloadRecord(value: unknown): value is DevicePayloadRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Parses an operational payload and unwraps the MQTT envelope persisted by the
 * backend. Flat payloads remain supported for older controllers and fixtures.
 */
export function parseDevicePayloadRecord(
  rawJson?: string | null,
  envelopeKey?: 'state' | 'telemetry'
): DevicePayloadRecord {
  if (!rawJson) return {};

  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (!isPayloadRecord(parsed)) return {};

    if (envelopeKey) {
      const enveloped = parsed[envelopeKey];
      if (isPayloadRecord(enveloped)) return enveloped;
    }

    return parsed;
  } catch {
    return {};
  }
}

/**
 * Safely parses statePayload JSON string from backend.
 */
export function parseDeviceState(rawJson?: string | null): ParsedDeviceState {
  const data = parseDevicePayloadRecord(rawJson, 'state');
  const rawState = data.isOn ?? data.state ?? data.power ?? data.status;
  const normalizedState = typeof rawState === 'string' ? rawState.toUpperCase() : rawState;
  const isOn =
    normalizedState === true ||
    normalizedState === 'ON' ||
    normalizedState === 'OPEN' ||
    normalizedState === 'ARMED';

  const brightness =
    typeof data.brightness === 'number' && Number.isFinite(data.brightness)
      ? data.brightness
      : typeof data.level === 'number' && Number.isFinite(data.level)
      ? data.level
      : null;

  const rawLockState = data.lockState ?? data.locked ?? data.isLocked ?? normalizedState;
  const normalizedLockState =
    typeof rawLockState === 'string' ? rawLockState.toUpperCase() : rawLockState;
  const isLocked =
    normalizedLockState === true || normalizedLockState === 'LOCKED' || normalizedLockState === 'SECURED'
      ? true
      : normalizedLockState === false || normalizedLockState === 'UNLOCKED'
      ? false
      : null;

  const rawOpenState = data.open ?? data.isOpen ?? normalizedState;
  const normalizedOpenState =
    typeof rawOpenState === 'string' ? rawOpenState.toUpperCase() : rawOpenState;
  const isOpen =
    normalizedOpenState === true || normalizedOpenState === 'OPEN'
      ? true
      : normalizedOpenState === false || normalizedOpenState === 'CLOSED'
      ? false
      : null;

  const targetTemperature =
    typeof data.targetTemperature === 'number' && Number.isFinite(data.targetTemperature)
      ? data.targetTemperature
      : typeof data.temperature === 'number' && Number.isFinite(data.temperature)
      ? data.temperature
      : null;

  const position =
    typeof data.position === 'number' && Number.isFinite(data.position) ? data.position : null;

  const gasLevelPercent =
    typeof data.gasLevelPercent === 'number' && Number.isFinite(data.gasLevelPercent)
      ? data.gasLevelPercent
      : typeof data.gasLevel === 'number' && Number.isFinite(data.gasLevel)
      ? data.gasLevel
      : typeof data.gas === 'number' && Number.isFinite(data.gas)
      ? data.gas
      : null;

  const gasPpm =
    typeof data.gasPpm === 'number' && Number.isFinite(data.gasPpm)
      ? data.gasPpm
      : typeof data.ppm === 'number' && Number.isFinite(data.ppm)
      ? data.ppm
      : null;

  const rawGasAlarm = data.gasAlarm ?? data.gasDetected ?? data.alarm;
  const gasAlarm =
    typeof rawGasAlarm === 'boolean'
      ? rawGasAlarm
      : normalizedState === 'ALARM' || normalizedState === 'HAZARD' || normalizedState === 'DANGER'
      ? true
      : normalizedState === 'NORMAL' || normalizedState === 'OK' || normalizedState === 'SAFE'
      ? false
      : null;

  const updatedAt =
    typeof data.updatedAt === 'string'
      ? data.updatedAt
      : typeof data.timestamp === 'string'
      ? data.timestamp
      : typeof data.lastConfirmedAt === 'string'
      ? data.lastConfirmedAt
      : null;

  return {
    isOn,
    isOpen,
    isLocked,
    brightness,
    targetTemperature,
    position,
    mode: typeof data.mode === 'string' ? data.mode : null,
    fanSpeed: typeof data.fanSpeed === 'string' ? data.fanSpeed : null,
    gasLevelPercent,
    gasPpm,
    gasAlarm,
    updatedAt,
    timestamp: updatedAt,
  };
}

/**
 * Safely parses latestTelemetry JSON string from backend.
 * Distinguishes genuine ambient sensor temperature from target thermostat setpoint.
 */
export function parseDeviceTelemetry(rawJson?: string | null): ParsedDeviceTelemetry {
  const data = parseDevicePayloadRecord(rawJson, 'telemetry');
    const ambient =
      typeof data.ambientTemperature === 'number'
        ? data.ambientTemperature
        : typeof data.currentTemperature === 'number'
        ? data.currentTemperature
        : typeof data.temperature === 'number'
        ? data.temperature
        : null;

    const target =
      typeof data.targetTemperature === 'number'
        ? data.targetTemperature
        : typeof data.setpoint === 'number'
        ? data.setpoint
        : null;

    const humidity =
      typeof data.humidity === 'number'
        ? data.humidity
        : typeof data.currentHumidity === 'number'
        ? data.currentHumidity
        : null;

    const batteryLevel =
      typeof data.battery === 'number'
        ? data.battery
        : typeof data.batteryLevel === 'number'
        ? data.batteryLevel
        : null;

    const signalRssi =
      typeof data.rssi === 'number'
        ? data.rssi
        : typeof data.signalRssi === 'number'
        ? data.signalRssi
        : null;

    const gasDetected =
      typeof data.gasDetected === 'boolean'
        ? data.gasDetected
        : typeof data.alarm === 'boolean'
        ? data.alarm
        : null;

    const motionDetected =
      typeof data.motionDetected === 'boolean'
        ? data.motionDetected
        : typeof data.motion === 'boolean'
        ? data.motion
        : null;

    const presenceDetected =
      typeof data.presenceDetected === 'boolean'
        ? data.presenceDetected
        : typeof data.occupied === 'boolean'
        ? data.occupied
        : null;

    const gasPpm = typeof data.gasPpm === 'number' ? data.gasPpm : typeof data.ppm === 'number' ? data.ppm : null;
    const gasLevelPercent =
      typeof data.gasLevelPercent === 'number'
        ? data.gasLevelPercent
        : typeof data.gasLevel === 'number'
        ? data.gasLevel
        : typeof data.gas === 'number'
        ? data.gas
        : typeof data.level === 'number'
        ? data.level
        : null;

    const presence = typeof data.presence === 'boolean' ? data.presence : presenceDetected;

    const recordedAt =
      typeof data.recordedAt === 'string'
        ? data.recordedAt
        : typeof data.timestamp === 'string'
        ? data.timestamp
        : typeof data.time === 'string'
        ? data.time
        : null;

    const rawGasAlarm = data.gasAlarm ?? data.gasDetected ?? data.alarm;
    const resolvedGasAlarm =
      typeof rawGasAlarm === 'boolean'
        ? rawGasAlarm
        : gasLevelPercent != null
        ? gasLevelPercent > 50
        : gasPpm != null
        ? gasPpm > 1000
        : null;

  return {
    ambientTemperature: ambient,
    targetTemperature: target,
    humidity,
    batteryLevel,
    signalRssi,
    gasDetected,
    motionDetected,
    presenceDetected,
    gasAlarm: resolvedGasAlarm,
    smokeAlarm: typeof data.smokeAlarm === 'boolean' ? data.smokeAlarm : null,
    gasPpm,
    gasLevelPercent,
    presence,
    recordedAt,
    updatedAt: recordedAt,
    timestamp: recordedAt,
  };
}


export interface NumericRange {
  min: number;
  max: number;
  step?: number;
  unit?: string;
}
