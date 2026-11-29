import type { DashboardSnapshot } from '../interfaces';

export const mockDashboardSnapshot: DashboardSnapshot = {
  totalManagedHouses: 128,
  vipOwners: 86,
  connectedSmartHomes: 102,
  activeAlerts: 7,
  kpis: [
    { id: 'VILLAS', label: 'Total Managed Villas', value: 128, trendPercent: 12.5, trend: 'UP', comparisonLabel: 'vs last month' },
    { id: 'OWNERS', label: 'VIP Owners', value: 86, trendPercent: 8.3, trend: 'UP', comparisonLabel: 'vs last month' },
    { id: 'CONNECTED_HOMES', label: 'Live Connected Smart Homes', value: 102, trendPercent: 10.7, trend: 'UP', comparisonLabel: 'vs last month' },
    { id: 'ALERTS', label: 'Active Alerts', value: 7, trendPercent: 22.2, trend: 'DOWN', comparisonLabel: 'vs last month' },
  ],
  analytics: {
    categories: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    tabs: [
      { id: 'OPERATIONAL_LOAD', label: 'Operational Load', unit: 'operations', series: [{ name: 'This Week', values: [320, 540, 290, 840, 620, 410, 520] }, { name: 'Last Week', values: [420, 360, 690, 280, 580, 220, 520] }] },
      { id: 'ENERGY_USAGE', label: 'Energy Usage', unit: 'kWh', series: [{ name: 'This Week', values: [560, 680, 620, 760, 690, 610, 640] }, { name: 'Last Week', values: [610, 640, 690, 700, 720, 680, 670] }] },
      { id: 'OCCUPANCY', label: 'Occupancy', unit: '%', series: [{ name: 'This Week', values: [66, 72, 78, 84, 91, 88, 79] }, { name: 'Last Week', values: [61, 69, 74, 80, 85, 82, 75] }] },
      { id: 'DEVICES_ONLINE', label: 'Devices Online', unit: 'devices', series: [{ name: 'This Week', values: [3560, 3588, 3612, 3597, 3630, 3644, 3628] }, { name: 'Last Week', values: [3512, 3540, 3558, 3570, 3589, 3602, 3594] }] },
    ],
  },
  regionalDistribution: {
    totalVillas: 128,
    regions: [
      { name: 'Casablanca', percentage: 48, color: '#ff6a00' },
      { name: 'Marrakech', percentage: 27, color: '#f4b472' },
      { name: 'Tangier', percentage: 15, color: '#c8cbd0' },
      { name: 'Rabat', percentage: 10, color: '#e1e3e6' },
    ],
  },
  energyUsage: {
    categories: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    periods: [
      {
        id: 'THIS_WEEK',
        label: 'This Week',
        comparisonLabel: 'Last Week',
        totalMwh: 3.42,
        trendPercent: -6.8,
        current: [380, 760, 580, 1180, 320, 48, 0],
        comparison: [710, 980, 760, 670, 1140, 1010, 720],
      },
      {
        id: 'LAST_WEEK',
        label: 'Last Week',
        comparisonLabel: 'Two Weeks Ago',
        totalMwh: 3.67,
        trendPercent: 4.1,
        current: [710, 980, 760, 670, 1140, 1010, 720],
        comparison: [640, 910, 720, 705, 1030, 940, 680],
      },
    ],
  },
  properties: [
    { id: 'villa-noor', name: 'Villa Noor', owner: 'Fatima Zahra', ownerTier: 'VIP', location: 'Marrakech', status: 'Online', connectedDevices: 42, totalDevices: 45, alerts: 0, imageAssetId: 'property.villa-noor.hero', imagePosition: 0 },
    { id: 'villa-oceanic', name: 'Villa Oceanic', owner: 'Youssef Benkirane', location: 'Casablanca', status: 'Online', connectedDevices: 38, totalDevices: 42, alerts: 1, imageAssetId: 'property.villa-oceanic.hero', imagePosition: 1 },
    { id: 'villa-atlas-view', name: 'Villa Atlas View', owner: 'Amina El Idrissi', ownerTier: 'VIP', location: 'Marrakech', status: 'Away', connectedDevices: 35, totalDevices: 40, alerts: 0, imageAssetId: 'property.villa-atlas-view.hero', imagePosition: 2 },
    { id: 'villa-palmier', name: 'Villa Palmier', owner: 'Hicham Alaoui', location: 'Rabat', status: 'Online', connectedDevices: 29, totalDevices: 32, alerts: 0, imageAssetId: 'property.villa-palmier.hero', imagePosition: 3 },
    { id: 'villa-azure', name: 'Villa Azure', owner: 'Karim Bennani', location: 'Tangier', status: 'Online', connectedDevices: 31, totalDevices: 35, alerts: 2, imageAssetId: 'property.villa-azure.hero', imagePosition: 4 },
  ],
  upcomingActivations: [
    { id: 'activation-sunset', scheduleLabel: 'Today, 11:00', villaName: 'Villa Sunset', location: 'Marrakech', imageAssetId: 'property.villa-sunset.thumb', imagePosition: 0 },
    { id: 'activation-atlas', scheduleLabel: 'Today, 15:30', villaName: 'Villa Atlas View', location: 'Marrakech', imageAssetId: 'property.villa-atlas-view.hero', imagePosition: 2 },
    { id: 'activation-oceanic', scheduleLabel: 'Tomorrow, 10:00', villaName: 'Villa Oceanic', location: 'Casablanca', imageAssetId: 'property.villa-oceanic.hero', imagePosition: 1 },
  ],
  liveOperations: [
    { id: 'operation-noor', villaName: 'Villa Noor', location: 'Marrakech', state: 'HEALTHY', message: 'All systems normal' },
    { id: 'operation-sapphire', villaName: 'Villa Sapphire', location: 'Casablanca', state: 'HEALTHY', message: 'All systems normal' },
    { id: 'operation-palmier', villaName: 'Villa Palmier', location: 'Rabat', state: 'HEALTHY', message: 'All systems normal' },
  ],
  systemHealth: [
    { id: 'CONNECTIVITY', label: 'Connectivity', state: 'HEALTHY' },
    { id: 'DEVICE_NETWORK', label: 'Device Network', state: 'HEALTHY' },
    { id: 'CLOUD_SERVICES', label: 'Cloud Services', state: 'HEALTHY' },
    { id: 'BACKUP', label: 'Backup Status', state: 'HEALTHY' },
  ],
  updatedAt: '2026-08-13T10:58:00.000Z',
};
