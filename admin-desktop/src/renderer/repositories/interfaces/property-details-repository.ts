export type PropertyDetailsImagePosition = 0 | 1 | 2 | 3 | 4;
export type PropertyLifecycleStatus = 'LIVE' | 'IN_SETUP' | 'PENDING';
export type PropertyHealth = 'HEALTHY' | 'ATTENTION' | 'OFFLINE';
export type OwnerAccessLevel = 'ALLOWED' | 'READ_ONLY' | 'DENIED';

export type PropertyKpi = {
  readonly id: 'ONLINE_DEVICES' | 'ACTIVE_ALERTS' | 'ENERGY_TODAY' | 'AUTOMATION_RULES';
  readonly label: string;
  readonly value: string;
  readonly detail: string;
  readonly health: PropertyHealth;
  readonly points: readonly number[];
};

export type PropertyActivity = {
  readonly id: string;
  readonly time: string;
  readonly event: string;
  readonly source: string;
  readonly actor: string;
};

export type InstalledEquipment = {
  /** Deployed device instance: the equipment operating at this property. */
  readonly instanceId: string;
  readonly displayName: string;
  readonly runtimeStatus: 'ONLINE' | 'OFFLINE' | 'DEGRADED' | 'MAINTENANCE';
  readonly installedDate: string;
  readonly roomId: string;
  readonly roomName: string;
  /** Supported catalog/model identity. */
  readonly catalogItemId: string;
  readonly modelId: string;
  readonly modelName: string;
  readonly modelCode: string;
  /** Allocated warehouse item identity; serial is traceability only. */
  readonly inventoryItemId: string;
  readonly inventorySerial: string;
  readonly inventoryCondition: 'NEW' | 'REFURBISHED' | 'USED';
  /** Effective owner permission for this deployed instance. */
  readonly ownerAccess: OwnerAccessLevel;
  readonly allowedCommands: readonly { readonly code: string; readonly label: string }[];
};

export type PropertyAlert = {
  readonly id: string;
  readonly severity: 'CRITICAL' | 'WARNING' | 'INFO';
  readonly title: string;
  readonly time: string;
  readonly detail?: string;
};

export type PropertyDetailsSnapshot = {
  readonly property: {
    readonly id: string;
    readonly name: string;
    readonly code: string;
    readonly lifecycleStatus: PropertyLifecycleStatus;
    readonly ownerName: string;
    readonly ownerTier?: 'VIP';
    readonly location: string;
    readonly contractTier: string;
    readonly rooms: number;
    readonly onlineDevices: number;
    readonly totalDevices: number;
    readonly gatewayStatus: PropertyHealth;
    readonly servicePlan: string;
    readonly imageAssetId: string;
    readonly imagePosition: PropertyDetailsImagePosition;
  };
  readonly kpis: readonly PropertyKpi[];
  readonly energyUsage: {
    readonly totalKwh: number;
    readonly comparisonPercent: number;
    readonly categories: readonly string[];
    readonly current: readonly number[];
    readonly previous: readonly number[];
  };
  readonly activities: readonly PropertyActivity[];
  readonly telemetry: readonly {
    readonly label: string;
    readonly value: string;
    readonly unit: string;
    readonly state: string;
  }[];
  readonly rooms: readonly { readonly id: string; readonly name: string; readonly floor: string; readonly deviceCount: number; readonly health: PropertyHealth }[];
  readonly gateway: {
    readonly displayName: string;
    readonly status: PropertyHealth;
    readonly firmware: string;
    readonly lastHeartbeat: string;
    readonly signalQuality: string;
    readonly connectedDevices: number;
  };
  readonly installedEquipment: readonly InstalledEquipment[];
  readonly owner: { readonly userId: string; readonly name: string; readonly email: string; readonly phone: string; readonly tier?: 'VIP' };
  readonly alerts: readonly PropertyAlert[];
  readonly readiness: {
    readonly percent: number;
    readonly checks: readonly { readonly label: string; readonly value: string; readonly complete: boolean }[];
  };
  readonly updatedAt: string;
};

export interface PropertyDetailsRepository {
  /** Future REST parity: GET /api/admin/housings/{houseId}/details */
  getSnapshot(houseId: string): Promise<PropertyDetailsSnapshot>;
  /** Future command endpoint; Electron never connects to a gateway directly. */
  restartGateway(houseId: string): Promise<{ readonly accepted: boolean; readonly message: string }>;
  /** Future diagnostics endpoint; returns only safe operational status. */
  runDiagnostics(houseId: string, deviceInstanceId?: string): Promise<{ readonly accepted: boolean; readonly message: string }>;
}
