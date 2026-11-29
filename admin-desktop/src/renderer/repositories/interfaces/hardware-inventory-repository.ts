export type HardwareAssetType =
  | "RASPBERRY_PI"
  | "ESP32"
  | "CASAHOST_BOX"
  | "GATEWAY"
  | "RELAY_MODULE"
  | "IR_BLASTER"
  | "SENSOR_MODULE";

export type HardwareAssetStatus =
  "IN_STOCK" | "INSTALLED" | "MAINTENANCE" | "RETIRED";

export type HardwareAsset = {
  readonly id: number;
  readonly assetName: string;
  readonly hardwareType: HardwareAssetType;
  readonly model?: string;
  readonly manufacturer?: string;
  readonly hardwareUid: string;
  readonly serialNumber?: string;
  readonly macAddress?: string;
  readonly firmwareVersion?: string;
  readonly hardwareRevision?: string;
  readonly status: HardwareAssetStatus;
  readonly notes?: string;
  readonly purchaseDate?: string;
  readonly vendor?: string;
  readonly purchaseReference?: string;
  readonly cost?: number;
  readonly createdAt?: string;
  readonly updatedAt?: string;
  readonly controllerNodeId?: number;
  readonly controllerName?: string;
  readonly propertyId?: number;
  readonly propertyName?: string;
  readonly clientAccountName?: string;
  readonly assignedAt?: string;
  readonly controllerAvailability?: "ONLINE" | "OFFLINE";
  readonly lastSeenAt?: string;
  readonly uptimeSeconds?: number;
  readonly associatedDeviceCount?: number;
  readonly desiredConfigurationVersion?: number;
  readonly appliedConfigurationVersion?: number;
  readonly associatedDevices?: readonly {
    readonly id: number;
    readonly displayName: string;
    readonly deviceType: string;
  }[];
};

export type HardwareAssetCounts = {
  readonly total: number;
  readonly inStock: number;
  readonly installed: number;
  readonly maintenance: number;
  readonly retired: number;
};

export type HardwareAssetPage = {
  readonly content: readonly HardwareAsset[];
  readonly page: number;
  readonly size: number;
  readonly totalElements: number;
  readonly totalPages: number;
  readonly first: boolean;
  readonly last: boolean;
  readonly counts: HardwareAssetCounts;
};

export type HardwareAssetFilters = {
  readonly page?: number;
  readonly size?: number;
  readonly search?: string;
  readonly hardwareType?: HardwareAssetType;
  readonly status?: HardwareAssetStatus;
  readonly propertyId?: number;
};

export type CreateHardwareAssetInput = {
  readonly assetName: string;
  readonly hardwareType: HardwareAssetType;
  readonly model?: string;
  readonly manufacturer?: string;
  readonly hardwareUid: string;
  readonly macAddress?: string;
  readonly firmwareVersion?: string;
  readonly hardwareRevision?: string;
  readonly status?: HardwareAssetStatus;
  readonly notes?: string;
  readonly purchaseDate?: string;
  readonly vendor?: string;
  readonly purchaseReference?: string;
  readonly cost?: number;
};

export interface HardwareInventoryRepository {
  list(filters: HardwareAssetFilters): Promise<HardwareAssetPage>;
  get(id: number): Promise<HardwareAsset>;
  create(input: CreateHardwareAssetInput): Promise<HardwareAsset>;
  update(id: number, input: CreateHardwareAssetInput): Promise<HardwareAsset>;
  transition(id: number, status: HardwareAssetStatus): Promise<HardwareAsset>;
  delete(id: number): Promise<void>;
  available(
    controllerType: Extract<
      HardwareAssetType,
      "RASPBERRY_PI" | "ESP32" | "CASAHOST_BOX" | "GATEWAY"
    >,
  ): Promise<readonly HardwareAsset[]>;
}
