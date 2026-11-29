import type {
  DeviceCapabilityId,
  DeviceCatalogItemId,
  DeviceCommandDefinitionId,
  DeviceInstanceId,
  DeviceInventoryItemId,
  DeviceModelId,
  EntityTimestamps,
  HouseId,
  IsoDateTime,
  PropertyDeviceAssignmentId,
  RoomDeviceAssignmentId,
  RoomId,
} from './shared';

export const DEVICE_CATEGORIES = [
  'SECURITY',
  'CLIMATE',
  'LIGHTING',
  'SAFETY',
  'COMFORT',
  'GATEWAY',
  'SENSORS',
] as const;

export type DeviceCategory = (typeof DEVICE_CATEGORIES)[number];

export const CONNECTIVITY_TYPES = [
  'WIFI',
  'ETHERNET',
  'ZIGBEE',
  'Z_WAVE',
  'THREAD',
  'BLUETOOTH',
  'MATTER',
  'WIRED',
] as const;

export type ConnectivityType = (typeof CONNECTIVITY_TYPES)[number];

export type DeviceStatus =
  | 'UNASSIGNED'
  | 'ALLOCATED'
  | 'INSTALLING'
  | 'ONLINE'
  | 'OFFLINE'
  | 'DEGRADED'
  | 'MAINTENANCE'
  | 'RETIRED';

export type DeviceCapabilityKind = 'READ' | 'CONTROL' | 'CONFIGURATION' | 'ADMINISTRATION';
export type DeviceCommandRisk = 'READ_ONLY' | 'STANDARD' | 'SENSITIVE' | 'ADMINISTRATIVE';
export const DEVICE_COMMAND_CODES = [
  'READ_STATE',
  'READ_EVENTS',
  'VIEW_STATUS',
  'TURN_ON',
  'TURN_OFF',
  'SET_BRIGHTNESS',
  'SET_TEMPERATURE',
  'INCREASE_TEMPERATURE',
  'DECREASE_TEMPERATURE',
  'SET_MODE',
  'SET_FAN_SPEED',
  'SET_SWING',
  'SET_ECO_MODE',
  'OPEN',
  'CLOSE',
  'STOP',
  'SET_POSITION',
  'LOCK',
  'UNLOCK',
  'ARM',
  'DISARM',
  'ENABLE_DETECTION',
  'DISABLE_DETECTION',
  'PAIR_DEVICE',
  'CONFIGURE_DEVICE',
  'CONFIGURE_SECURITY',
  'CONFIGURE_CAMERA',
  'MANAGE_USERS',
  'UPDATE_FIRMWARE',
  'RESTART_GATEWAY',
] as const;

export type DeviceCommandCode = (typeof DEVICE_COMMAND_CODES)[number];
export type CommandParameterType = 'BOOLEAN' | 'INTEGER' | 'DECIMAL' | 'STRING' | 'ENUM';

export type DeviceCommandParameter = {
  readonly name: string;
  readonly type: CommandParameterType;
  readonly required: boolean;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly allowedValues?: readonly string[];
  readonly unit?: string;
};

export type DeviceCommandDefinition = {
  readonly id: DeviceCommandDefinitionId;
  readonly code: DeviceCommandCode;
  readonly label: string;
  readonly description: string;
  readonly kind: DeviceCapabilityKind;
  readonly risk: DeviceCommandRisk;
  readonly requiresConfirmation: boolean;
  readonly requiresAudit: boolean;
  readonly parameters: readonly DeviceCommandParameter[];
};

export type DeviceCapability = {
  readonly id: DeviceCapabilityId;
  readonly code: string;
  readonly label: string;
  readonly kind: DeviceCapabilityKind;
  readonly commandDefinitionIds: readonly DeviceCommandDefinitionId[];
};

export type DeviceModel = {
  readonly id: DeviceModelId;
  readonly manufacturer: string;
  readonly modelCode: string;
  readonly displayName: string;
  readonly category: DeviceCategory;
  readonly connectivity: readonly ConnectivityType[];
  readonly capabilityIds: readonly DeviceCapabilityId[];
  readonly imageAssetId?: string;
};

export type DeviceCatalogItem = EntityTimestamps & {
  readonly id: DeviceCatalogItemId;
  readonly deviceModelId: DeviceModelId;
  readonly supported: boolean;
  readonly approvedForDeployment: boolean;
  readonly notes?: string;
};

export type InventoryCondition = 'NEW' | 'REFURBISHED' | 'USED' | 'DAMAGED';
export type InventoryStatus = 'AVAILABLE' | 'RESERVED' | 'ALLOCATED' | 'RMA' | 'RETIRED';

export type DeviceInventoryItem = EntityTimestamps & {
  readonly id: DeviceInventoryItemId;
  readonly deviceModelId: DeviceModelId;
  readonly serialNumber: string;
  readonly condition: InventoryCondition;
  readonly status: InventoryStatus;
  readonly warehouseLocation?: string;
};

export type DeviceInstance = EntityTimestamps & {
  readonly id: DeviceInstanceId;
  readonly inventoryItemId: DeviceInventoryItemId;
  readonly deviceModelId: DeviceModelId;
  readonly status: DeviceStatus;
  readonly displayName: string;
  readonly installedAt?: IsoDateTime;
  readonly lastSeenAt?: IsoDateTime;
};

export type PropertyDeviceAssignment = EntityTimestamps & {
  readonly id: PropertyDeviceAssignmentId;
  readonly deviceInstanceId: DeviceInstanceId;
  readonly houseId: HouseId;
  readonly assignedAt: IsoDateTime;
  readonly unassignedAt?: IsoDateTime;
};

export type RoomDeviceAssignment = EntityTimestamps & {
  readonly id: RoomDeviceAssignmentId;
  readonly deviceInstanceId: DeviceInstanceId;
  readonly houseId: HouseId;
  readonly roomId: RoomId;
  readonly assignedAt: IsoDateTime;
  readonly unassignedAt?: IsoDateTime;
};
