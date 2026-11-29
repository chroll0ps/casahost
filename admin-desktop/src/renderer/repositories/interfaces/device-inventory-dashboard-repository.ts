import type { DeviceCategory, InventoryCondition } from '../../types/domain';

export type InventoryOperationalStatus = 'AVAILABLE' | 'RESERVED' | 'ALLOCATED' | 'ATTENTION' | 'RMA' | 'RETIRED';
export type DeviceControlMode = 'CONTROLLABLE' | 'READ_ONLY';
export type DeviceSecuritySensitivity = 'STANDARD' | 'SENSITIVE' | 'CRITICAL';

export type InventoryPropertyOption = {
  readonly id: string;
  readonly name: string;
  readonly rooms: readonly { readonly id: string; readonly name: string }[];
};

export type InventoryCatalogModel = {
  readonly id: string;
  readonly catalogItemId: string;
  readonly displayName: string;
  readonly manufacturer: string;
  readonly modelCode: string;
  readonly category: DeviceCategory;
  readonly connectivity: readonly string[];
  readonly powerType: string;
  readonly suitableRoomTypes: readonly string[];
  readonly capabilities: readonly string[];
  readonly commandCodes: readonly string[];
  readonly controlMode: DeviceControlMode;
  readonly securitySensitivity: DeviceSecuritySensitivity;
  readonly firmwareCompatibility: string;
  readonly imageAssetId: string;
  readonly imagePosition: number;
  readonly lowStockThreshold: number;
};

export type InventoryPhysicalUnit = {
  readonly id: string;
  readonly modelId: string;
  readonly serialNumber: string;
  readonly condition: InventoryCondition;
  readonly status: InventoryOperationalStatus;
  readonly warehouseLocation: string;
  readonly batteryPercent?: number | undefined;
  readonly firmwareVersion: string;
  readonly pairingIntent: 'DRAFT' | 'REQUESTED' | 'READY';
  readonly propertyId?: string | undefined;
  readonly roomId?: string | undefined;
  readonly deviceInstanceId?: string | undefined;
  readonly updatedAt: string;
};

export type InventoryInstalledInstance = {
  readonly id: string;
  readonly inventoryUnitId: string;
  readonly modelId: string;
  readonly runtimeStatus: 'ONLINE' | 'OFFLINE' | 'DEGRADED';
  readonly propertyId: string;
  readonly roomId: string;
  readonly lastSeenAt: string;
};

export type DeviceInventoryDashboardFilters = {
  readonly propertyId?: string | undefined;
  readonly roomId?: string | undefined;
  readonly category?: DeviceCategory | undefined;
  readonly status?: InventoryOperationalStatus | undefined;
  readonly condition?: InventoryCondition | undefined;
  readonly search?: string | undefined;
};

export type DeviceInventoryRecord = {
  readonly model: InventoryCatalogModel;
  readonly units: readonly InventoryPhysicalUnit[];
  readonly installedInstances: readonly InventoryInstalledInstance[];
  readonly counts: Readonly<Record<InventoryOperationalStatus, number>>;
};

export type DeviceInventoryMetrics = {
  readonly totalUnits: number;
  readonly available: number;
  readonly ready: number;
  readonly allocated: number;
  readonly attention: number;
};

export type DeviceInventoryDashboardSnapshot = {
  readonly catalog: readonly InventoryCatalogModel[];
  readonly records: readonly DeviceInventoryRecord[];
  readonly allModelCount: number;
  readonly visibleUnitCount: number;
  readonly metrics: DeviceInventoryMetrics;
  readonly categoryTotals: readonly { readonly category: DeviceCategory; readonly models: number; readonly units: number; readonly available: number }[];
  readonly statusTotals: readonly { readonly status: InventoryOperationalStatus; readonly count: number }[];
  readonly properties: readonly InventoryPropertyOption[];
  readonly allocationReadiness: {
    readonly percentage: number;
    readonly firmwareValidated: number;
    readonly stockAvailable: number;
    readonly pairReady: number;
    readonly clientReady: number;
  };
  readonly lowStock: readonly { readonly modelId: string; readonly displayName: string; readonly modelCode: string; readonly remaining: number; readonly threshold: number; readonly imagePosition: number }[];
  /** Proof boundary used by tests: inventory mutations never modify owner policy. */
  readonly ownerPermissionRevision: string;
  readonly updatedAt: string;
};

export type RegisterInventoryDeviceInput = {
  readonly modelId: string;
  readonly serialNumber: string;
  readonly condition: InventoryCondition;
  readonly warehouseLocation: string;
  readonly pairingIntent: 'DRAFT' | 'REQUESTED' | 'READY';
  readonly assetName?: string | undefined;
  readonly hardwareType?: string | undefined;
  readonly manufacturer?: string | undefined;
  readonly macAddress?: string | undefined;
  readonly firmwareVersion?: string | undefined;
  readonly hardwareRevision?: string | undefined;
  readonly notes?: string | undefined;
  readonly purchaseDate?: string | undefined;
  readonly vendor?: string | undefined;
  readonly purchaseReference?: string | undefined;
  readonly cost?: number | undefined;
};

export type AllocateInventoryUnitInput = {
  readonly unitId: string;
  readonly propertyId: string;
  readonly roomId: string;
};

export interface DeviceInventoryDashboardRepository {
  /** Future REST parity: GET /api/admin/device-inventory/dashboard */
  getSnapshot(filters: DeviceInventoryDashboardFilters): Promise<DeviceInventoryDashboardSnapshot>;
  /** Registers warehouse hardware only; Electron never communicates with the physical unit. */
  registerDevice(input: RegisterInventoryDeviceInput): Promise<DeviceInventoryDashboardSnapshot>;
  reserveUnit(input: AllocateInventoryUnitInput): Promise<DeviceInventoryDashboardSnapshot>;
  releaseUnit(unitId: string): Promise<DeviceInventoryDashboardSnapshot>;
  markAttention(unitId: string): Promise<DeviceInventoryDashboardSnapshot>;
}
