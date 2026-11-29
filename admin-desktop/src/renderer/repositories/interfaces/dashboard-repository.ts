export type DashboardTrend = 'UP' | 'DOWN';
export type DashboardHealthState = 'HEALTHY' | 'DEGRADED' | 'OFFLINE';

export type DashboardKpi = {
  readonly id: 'VILLAS' | 'OWNERS' | 'CONNECTED_HOMES' | 'ALERTS';
  readonly label: string;
  readonly value: number;
  readonly trendPercent: number;
  readonly trend: DashboardTrend;
  readonly comparisonLabel: string;
};

export type DashboardSeries = {
  readonly name: string;
  readonly values: readonly number[];
};

export type DashboardAnalyticsTab = {
  readonly id: 'OPERATIONAL_LOAD' | 'ENERGY_USAGE' | 'OCCUPANCY' | 'DEVICES_ONLINE';
  readonly label: string;
  readonly unit: string;
  readonly series: readonly [DashboardSeries, DashboardSeries];
};

export type DashboardRegion = {
  readonly name: 'Casablanca' | 'Marrakech' | 'Tangier' | 'Rabat';
  readonly percentage: number;
  readonly color: string;
};

export type DashboardEnergyPeriod = {
  readonly id: 'THIS_WEEK' | 'LAST_WEEK';
  readonly label: string;
  readonly comparisonLabel: string;
  readonly totalMwh: number;
  readonly trendPercent: number;
  readonly current: readonly number[];
  readonly comparison: readonly number[];
};

export type DashboardPropertyRow = {
  readonly id: string;
  readonly name: string;
  readonly owner: string;
  readonly ownerTier?: 'VIP';
  readonly location: string;
  readonly status: 'Online' | 'Away';
  readonly connectedDevices: number;
  readonly totalDevices: number;
  readonly alerts: number;
  readonly imageAssetId: string;
  readonly imagePosition: 0 | 1 | 2 | 3 | 4;
};

export type DashboardActivation = {
  readonly id: string;
  readonly scheduleLabel: string;
  readonly villaName: string;
  readonly location: string;
  readonly imageAssetId: string;
  readonly imagePosition: 0 | 1 | 2 | 3 | 4;
};

export type DashboardLiveOperation = {
  readonly id: string;
  readonly villaName: string;
  readonly location: string;
  readonly state: DashboardHealthState;
  readonly message: string;
};

export type DashboardHealthItem = {
  readonly id: 'CONNECTIVITY' | 'DEVICE_NETWORK' | 'CLOUD_SERVICES' | 'BACKUP';
  readonly label: string;
  readonly state: DashboardHealthState;
};

export type DashboardSnapshot = {
  /** Compatibility summaries retained while clients migrate to the richer KPI contract. */
  readonly totalManagedHouses: number;
  readonly vipOwners: number;
  readonly connectedSmartHomes: number;
  readonly activeAlerts: number;
  readonly kpis: readonly DashboardKpi[];
  readonly analytics: {
    readonly categories: readonly string[];
    readonly tabs: readonly DashboardAnalyticsTab[];
  };
  readonly regionalDistribution: {
    readonly totalVillas: number;
    readonly regions: readonly DashboardRegion[];
  };
  readonly energyUsage: {
    readonly categories: readonly string[];
    readonly periods: readonly DashboardEnergyPeriod[];
  };
  readonly properties: readonly DashboardPropertyRow[];
  readonly upcomingActivations: readonly DashboardActivation[];
  readonly liveOperations: readonly DashboardLiveOperation[];
  readonly systemHealth: readonly DashboardHealthItem[];
  readonly updatedAt: string;
};

export interface DashboardRepository {
  getSnapshot(): Promise<DashboardSnapshot>;
}
