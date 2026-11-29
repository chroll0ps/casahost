import type {
  DeviceCapabilityKind,
  DeviceCommandCode,
  DeviceCommandRisk,
} from './devices';

export type DeviceCommandPolicy = {
  readonly kind: DeviceCapabilityKind;
  readonly risk: DeviceCommandRisk;
  readonly requiresConfirmation: boolean;
  readonly requiresAudit: boolean;
};

const readOnlyPolicy = {
  kind: 'READ',
  risk: 'READ_ONLY',
  requiresConfirmation: false,
  requiresAudit: false,
} as const satisfies DeviceCommandPolicy;

const standardControlPolicy = {
  kind: 'CONTROL',
  risk: 'STANDARD',
  requiresConfirmation: false,
  requiresAudit: false,
} as const satisfies DeviceCommandPolicy;

const sensitiveControlPolicy = {
  kind: 'CONTROL',
  risk: 'SENSITIVE',
  requiresConfirmation: true,
  requiresAudit: true,
} as const satisfies DeviceCommandPolicy;

const administrationPolicy = {
  kind: 'ADMINISTRATION',
  risk: 'ADMINISTRATIVE',
  requiresConfirmation: true,
  requiresAudit: true,
} as const satisfies DeviceCommandPolicy;

const configurationPolicy = {
  kind: 'CONFIGURATION',
  risk: 'ADMINISTRATIVE',
  requiresConfirmation: true,
  requiresAudit: true,
} as const satisfies DeviceCommandPolicy;

export const DEVICE_COMMAND_POLICIES = {
  READ_STATE: readOnlyPolicy,
  READ_EVENTS: readOnlyPolicy,
  VIEW_STATUS: readOnlyPolicy,
  TURN_ON: standardControlPolicy,
  TURN_OFF: standardControlPolicy,
  SET_BRIGHTNESS: standardControlPolicy,
  SET_TEMPERATURE: standardControlPolicy,
  INCREASE_TEMPERATURE: standardControlPolicy,
  DECREASE_TEMPERATURE: standardControlPolicy,
  SET_MODE: standardControlPolicy,
  SET_FAN_SPEED: standardControlPolicy,
  SET_SWING: standardControlPolicy,
  SET_ECO_MODE: standardControlPolicy,
  OPEN: standardControlPolicy,
  CLOSE: standardControlPolicy,
  STOP: standardControlPolicy,
  SET_POSITION: standardControlPolicy,
  LOCK: sensitiveControlPolicy,
  UNLOCK: sensitiveControlPolicy,
  ARM: sensitiveControlPolicy,
  DISARM: sensitiveControlPolicy,
  ENABLE_DETECTION: sensitiveControlPolicy,
  DISABLE_DETECTION: sensitiveControlPolicy,
  PAIR_DEVICE: administrationPolicy,
  CONFIGURE_DEVICE: configurationPolicy,
  CONFIGURE_SECURITY: configurationPolicy,
  CONFIGURE_CAMERA: configurationPolicy,
  MANAGE_USERS: administrationPolicy,
  UPDATE_FIRMWARE: administrationPolicy,
  RESTART_GATEWAY: administrationPolicy,
} as const satisfies Record<DeviceCommandCode, DeviceCommandPolicy>;

export const DEVICE_CAPABILITY_PROFILES = {
  LIGHT: ['READ_STATE', 'TURN_ON', 'TURN_OFF', 'SET_BRIGHTNESS'],
  AC: [
    'READ_STATE',
    'TURN_ON',
    'TURN_OFF',
    'SET_TEMPERATURE',
    'INCREASE_TEMPERATURE',
    'DECREASE_TEMPERATURE',
    'SET_MODE',
    'SET_FAN_SPEED',
    'SET_SWING',
    'SET_ECO_MODE',
  ],
  CURTAINS: ['READ_STATE', 'OPEN', 'CLOSE', 'STOP', 'SET_POSITION'],
  LOCK: ['READ_STATE', 'READ_EVENTS', 'LOCK', 'UNLOCK'],
  ALARM: ['READ_STATE', 'READ_EVENTS', 'ARM', 'DISARM'],
  CAMERA: [
    'VIEW_STATUS',
    'READ_EVENTS',
    'ENABLE_DETECTION',
    'DISABLE_DETECTION',
    'CONFIGURE_CAMERA',
  ],
  SENSOR: ['READ_STATE', 'READ_EVENTS'],
  GATEWAY: ['VIEW_STATUS', 'READ_EVENTS', 'RESTART_GATEWAY', 'CONFIGURE_DEVICE'],
} as const satisfies Record<string, readonly DeviceCommandCode[]>;

export type DeviceCapabilityProfile = keyof typeof DEVICE_CAPABILITY_PROFILES;

export function profileSupportsCommand(
  profile: DeviceCapabilityProfile,
  command: DeviceCommandCode,
): boolean {
  return (DEVICE_CAPABILITY_PROFILES[profile] as readonly DeviceCommandCode[]).includes(command);
}

export function isSensitiveCommand(command: DeviceCommandCode): boolean {
  const { risk } = DEVICE_COMMAND_POLICIES[command];
  return risk === 'SENSITIVE' || risk === 'ADMINISTRATIVE';
}
