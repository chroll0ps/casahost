export type RoomImagePosition = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type RoomHealth = 'HEALTHY' | 'ATTENTION' | 'OFFLINE' | 'UNKNOWN';
export type RoomDeviceCategory = 'Climate' | 'Lighting' | 'Security & Sensors' | 'Safety' | 'Comfort';
export type OwnerControlLevel = 'ALLOWED' | 'LIMITED' | 'READ_ONLY' | 'NONE' | 'UNKNOWN';

export type RoomDirectoryItem = {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly floor: string;
  readonly zone: string;
  readonly areaSquareMetres: number;
  readonly deviceCount: number;
  readonly health: RoomHealth;
  readonly imageAssetId: string;
  readonly imagePosition: RoomImagePosition;
};

export type RoomConfiguration = {
  readonly targetTemperature: number;
  readonly targetHumidity: number;
  readonly fanSpeed: 'Auto' | 'Low' | 'Medium' | 'High';
  readonly climateMode: 'Cool' | 'Heat' | 'Auto' | 'Off';
  readonly defaultLightingScene: 'Relax' | 'Bright' | 'Reading' | 'Night';
  readonly dimLevel: number;
  readonly accentLights: boolean;
  readonly nightLights: boolean;
  readonly accessLevel: 'Private' | 'Shared' | 'Staff only';
  readonly doorLockPolicy: 'Auto Lock' | 'Manual' | 'Scheduled';
  readonly occupancyVisibility: 'Restricted' | 'Owner & Staff' | 'Staff only';
  readonly guestAccess: boolean;
  readonly morningTime: string;
  readonly dayTime: string;
  readonly eveningTime: string;
  readonly nightTime: string;
  readonly notes: string;
};

export type OwnerCommand = { readonly code: string; readonly label: string };

export type RoomDeviceRecord = {
  readonly id: string;
  readonly deviceType: string;
  readonly category: RoomDeviceCategory;
  readonly catalogItemId: string;
  readonly modelId: string;
  readonly modelName: string;
  readonly modelCode: string;
  readonly capabilities: readonly string[];
  readonly inventoryAvailable: number;
  readonly inventoryCondition: 'NEW' | 'REFURBISHED' | 'USED' | 'UNKNOWN';
  readonly inventoryItemId?: string;
  readonly serialNumber?: string;
  readonly deviceInstanceId?: string;
  /** Installed instance identifier in the owner-access read model, when this device is authorable there. */
  readonly ownerAccessDeviceInstanceId?: string;
  readonly assignedRoomId?: string;
  readonly assignedRoomName?: string;
  readonly runtimeStatus: 'ONLINE' | 'OFFLINE' | 'DEGRADED' | 'UNPAIRED' | 'UNKNOWN';
  readonly ownerControl: OwnerControlLevel;
  readonly ownerCommands: readonly OwnerCommand[];
};

export type RoomAutomation = {
  readonly id: string;
  readonly name: string;
  readonly trigger: string;
  readonly action: string;
  readonly enabled: boolean;
};

export type RoomActivity = {
  readonly id: string;
  readonly time: string;
  readonly event: string;
  readonly source: string;
  readonly actor: string;
};

export type RoomConfiguratorSnapshot = {
  readonly property: { readonly id: string; readonly name: string; readonly imageAssetId: string; readonly imagePosition: number; readonly ownerAccessUserId: string; readonly ownerAccessHouseId: string };
  readonly floors: readonly { readonly name: string; readonly rooms: readonly RoomDirectoryItem[] }[];
  readonly room: RoomDirectoryItem;
  /** Room identifier in the owner-access aggregate; kept separate from configurator routing identity. */
  readonly ownerAccessRoomId: string;
  readonly configuration: RoomConfiguration;
  readonly activePresets: readonly { readonly id: string; readonly label: string; readonly value: string; readonly active: boolean }[];
  readonly devices: readonly RoomDeviceRecord[];
  readonly automations: readonly RoomAutomation[];
  readonly activities: readonly RoomActivity[];
  readonly updatedAt: string;
};

export type AllocateRoomDeviceInput = { readonly roomId: string; readonly deviceRecordId: string };

export interface RoomConfiguratorRepository {
  /** Future REST parity: GET /api/admin/rooms/{roomId}/configurator */
  getSnapshot(roomId: string): Promise<RoomConfiguratorSnapshot>;
  /** Future REST parity: PUT /api/admin/rooms/{roomId}/configuration */
  saveConfiguration(roomId: string, configuration: RoomConfiguration): Promise<RoomConfiguratorSnapshot>;
  /** Allocates a physical inventory item; it never changes owner permissions. */
  allocateDevice(input: AllocateRoomDeviceInput): Promise<RoomConfiguratorSnapshot>;
  /** Removes the physical room assignment; owner policy remains unchanged. */
  unassignDevice(roomId: string, deviceRecordId: string): Promise<RoomConfiguratorSnapshot>;
  toggleAutomation(roomId: string, automationId: string, enabled: boolean): Promise<RoomConfiguratorSnapshot>;
}
