export type PortfolioPropertyStatus = 'LIVE' | 'IN_SETUP' | 'PENDING';
export type PortfolioHealthState = 'HEALTHY' | 'SETUP' | 'ATTENTION';
export type PortfolioImagePosition = 0 | 1 | 2 | 3 | 4;

export type PortfolioTelemetry = {
  readonly id: 'SOLAR_BATTERY' | 'ENERGY_LOAD' | 'HVAC' | 'WATER_SYSTEM' | 'GATEWAY';
  readonly label: string;
  readonly value: string;
  readonly detail: string;
  readonly stateLabel: string;
  readonly health: PortfolioHealthState;
};

export type PortfolioChartSeries = {
  readonly name: string;
  readonly values: readonly number[];
};

export type PortfolioContract = {
  readonly state: 'ACTIVE' | 'REVIEW';
  readonly type: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly timeRemaining: string;
};

export type PortfolioMaintenance = {
  readonly id: string;
  readonly date: string;
  readonly title: string;
  readonly status: 'SCHEDULED' | 'PENDING';
};

export type PortfolioEvent = {
  readonly id: string;
  readonly time: string;
  readonly message: string;
  readonly accent: 'GREEN' | 'BLUE' | 'ORANGE';
};

export type PortfolioFeaturedProperty = {
  readonly id: string;
  readonly name: string;
  readonly city: string;
  readonly country: string;
  readonly status: PortfolioPropertyStatus;
  readonly imageAssetId: string;
  readonly imagePosition: PortfolioImagePosition;
  readonly viewSummary: string;
  readonly owner: string;
  readonly ownerTier?: 'VIP';
  readonly propertyCode: string;
  readonly managedSince: string;
  readonly onlineDevices: number;
  readonly totalDevices: number;
  readonly systemHealth: PortfolioHealthState;
  readonly telemetry: readonly PortfolioTelemetry[];
  readonly energyUsage: {
    readonly categories: readonly string[];
    readonly current: readonly number[];
    readonly previous: readonly number[];
  };
  readonly indoorTemperature: {
    readonly categories: readonly string[];
    readonly livingRoom: readonly number[];
    readonly bedrooms: readonly number[];
  };
  readonly contract: PortfolioContract;
  readonly maintenance: readonly PortfolioMaintenance[];
  readonly events: readonly PortfolioEvent[];
};

export type PortfolioRow = {
  readonly id: string;
  readonly name: string;
  readonly city: string;
  readonly owner: string;
  readonly ownerTier?: 'VIP';
  readonly status: PortfolioPropertyStatus;
  readonly onlineDevices: number;
  readonly totalDevices: number;
  readonly energyTodayKwh?: number;
  readonly energyTrendPercent?: number;
  readonly health: PortfolioHealthState;
  readonly alerts: number;
  readonly imageAssetId: string;
  readonly imagePosition: PortfolioImagePosition;
};

export type HousingsPortfolioSnapshot = {
  readonly featuredProperties: readonly PortfolioFeaturedProperty[];
  readonly portfolioRows: readonly PortfolioRow[];
  readonly statusCounts: Readonly<Record<PortfolioPropertyStatus, number>>;
  readonly filters: {
    readonly locations: readonly string[];
    readonly owners: readonly string[];
  };
  readonly updatedAt: string;
};

export interface HousingsPortfolioRepository {
  /** Future REST parity: GET /api/admin/housings/portfolio */
  getSnapshot(): Promise<HousingsPortfolioSnapshot>;
  updateProperty?(id: string, data: { name?: string; city?: string; country?: string; address?: string; type?: string }): Promise<void>;
  archiveProperty?(id: string): Promise<void>;
  deleteProperty?(id: string): Promise<void>;
}
