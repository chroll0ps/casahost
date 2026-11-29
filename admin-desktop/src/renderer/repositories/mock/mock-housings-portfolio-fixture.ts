import type {
  HousingsPortfolioSnapshot,
  PortfolioFeaturedProperty,
  PortfolioImagePosition,
  PortfolioPropertyStatus,
} from '../interfaces';

type PropertySeed = {
  readonly id: string;
  readonly name: string;
  readonly city: string;
  readonly owner: string;
  readonly code: string;
  readonly position: PortfolioImagePosition;
  readonly status: PortfolioPropertyStatus;
  readonly rooms: string;
  readonly managedSince: string;
  readonly online: number;
  readonly total: number;
  readonly energy: number;
  readonly energyTrend: number;
  readonly battery: number;
  readonly load: number;
  readonly temperature: number;
  readonly water: number;
};

const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

function createProperty(seed: PropertySeed): PortfolioFeaturedProperty {
  const factor = seed.position + 1;
  const setup = seed.status !== 'LIVE';
  return {
    id: seed.id,
    name: seed.name,
    city: seed.city,
    country: 'Morocco',
    status: seed.status,
    imageAssetId: `villa.${seed.id}.hero`,
    imagePosition: seed.position,
    viewSummary: seed.rooms,
    owner: seed.owner,
    ...(seed.position < 3 ? { ownerTier: 'VIP' as const } : {}),
    propertyCode: seed.code,
    managedSince: seed.managedSince,
    onlineDevices: seed.online,
    totalDevices: seed.total,
    systemHealth: setup ? 'SETUP' : 'HEALTHY',
    telemetry: [
      { id: 'SOLAR_BATTERY', label: 'Solar Battery', value: `${seed.battery}%`, detail: `${(seed.battery * 0.05).toFixed(1)} kWh`, stateLabel: setup ? 'Commissioning' : 'Charging', health: setup ? 'SETUP' : 'HEALTHY' },
      { id: 'ENERGY_LOAD', label: 'Energy Load', value: seed.load.toFixed(2), detail: 'kW', stateLabel: setup ? 'Calibrating' : 'Normal', health: setup ? 'SETUP' : 'HEALTHY' },
      { id: 'HVAC', label: 'HVAC / AC', value: `${seed.temperature}°c`, detail: '', stateLabel: setup ? 'Testing' : 'Cooling', health: setup ? 'SETUP' : 'HEALTHY' },
      { id: 'WATER_SYSTEM', label: 'Water System', value: `${seed.water}%`, detail: '', stateLabel: setup ? 'Inspecting' : 'Normal', health: setup ? 'SETUP' : 'HEALTHY' },
      { id: 'GATEWAY', label: 'Gateway', value: setup ? 'Setup' : 'Online', detail: '', stateLabel: setup ? 'Provisioning' : 'Strong', health: setup ? 'SETUP' : 'HEALTHY' },
    ],
    energyUsage: {
      categories: days,
      current: [510, 680, 470, 875, 280, 90, 55].map((value) => value + factor * 8),
      previous: [680, 810, 610, 570, 930, 820, 530].map((value) => value - factor * 5),
    },
    indoorTemperature: {
      categories: days,
      livingRoom: [24, 27, 25, 28, 25, 24, 28, 24].map((value) => value + (factor % 2)),
      bedrooms: [22, 24, 21, 25, 22, 24, 22, 20].map((value) => value + (factor % 2)),
    },
    contract: {
      state: setup ? 'REVIEW' : 'ACTIVE',
      type: setup ? 'Setup' : 'Premium',
      startDate: seed.managedSince,
      endDate: setup ? 'Sep 18, 2026' : 'Jan 11, 2026',
      timeRemaining: setup ? 'Review due' : `${228 - factor * 9} days`,
    },
    maintenance: [
      { id: `${seed.id}-m1`, date: 'May 15, 2025', title: setup ? 'Gateway Commissioning' : 'AC System Service', status: 'SCHEDULED' },
      { id: `${seed.id}-m2`, date: 'May 20, 2025', title: 'Water Filter Replacement', status: 'SCHEDULED' },
      { id: `${seed.id}-m3`, date: 'Jun 03, 2025', title: 'Solar Panel Cleaning', status: setup ? 'PENDING' : 'SCHEDULED' },
    ],
    events: [
      { id: `${seed.id}-e1`, time: 'Today, 09:23', message: setup ? 'Gateway provisioning started' : 'Solar battery charging started', accent: 'GREEN' },
      { id: `${seed.id}-e2`, time: 'Today, 07:15', message: `AC temperature set to ${seed.temperature}°C`, accent: 'BLUE' },
      { id: `${seed.id}-e3`, time: 'Yesterday, 18:42', message: 'Water pump turned on', accent: 'BLUE' },
      { id: `${seed.id}-e4`, time: 'Yesterday, 14:05', message: setup ? 'Commissioning checklist updated' : 'Energy usage above normal', accent: 'ORANGE' },
    ],
  };
}

const seeds: readonly PropertySeed[] = [
  { id: 'noor', name: 'Villa Noor', city: 'Marrakech', owner: 'Fatima Zahra', code: 'VH-0014', position: 0, status: 'LIVE', rooms: '5 Bedrooms • Courtyard View', managedSince: 'Mar 08, 2024', online: 42, total: 45, energy: 18.6, energyTrend: -6.2, battery: 81, load: 2.15, temperature: 23, water: 89 },
  { id: 'oceanic', name: 'Villa Oceanic', city: 'Casablanca', owner: 'Youssef Benkirane', code: 'VH-0021', position: 1, status: 'LIVE', rooms: '4 Bedrooms • Ocean View', managedSince: 'Jan 12, 2024', online: 38, total: 42, energy: 22.4, energyTrend: -4.1, battery: 76, load: 2.48, temperature: 24, water: 85 },
  { id: 'atlas-view', name: 'Villa Atlas View', city: 'Marrakech', owner: 'Amina El Idrissi', code: 'VH-0033', position: 2, status: 'LIVE', rooms: '6 Bedrooms • Mountain View', managedSince: 'Feb 04, 2024', online: 35, total: 40, energy: 15.2, energyTrend: -8.3, battery: 92, load: 1.86, temperature: 22, water: 91 },
  { id: 'palmier', name: 'Villa Palmier', city: 'Rabat', owner: 'Hicham Aboui', code: 'VH-0048', position: 3, status: 'LIVE', rooms: '5 Bedrooms • Garden View', managedSince: 'Apr 17, 2024', online: 29, total: 32, energy: 11.8, energyTrend: -2.7, battery: 69, load: 2.06, temperature: 24, water: 78 },
  { id: 'azure', name: 'Villa Azure', city: 'Tangier', owner: 'Karim Bennani', code: 'VH-0056', position: 4, status: 'IN_SETUP', rooms: '4 Bedrooms • Bay View', managedSince: 'May 02, 2025', online: 31, total: 35, energy: 0, energyTrend: 0, battery: 54, load: 1.32, temperature: 25, water: 72 },
] as const;

const featuredProperties = seeds.map(createProperty);

export const mockHousingsPortfolioSnapshot: HousingsPortfolioSnapshot = {
  featuredProperties,
  portfolioRows: seeds.map((seed) => ({
    id: seed.id,
    name: seed.name,
    city: seed.city,
    owner: seed.owner,
    ...(seed.position < 3 ? { ownerTier: 'VIP' as const } : {}),
    status: seed.status,
    onlineDevices: seed.online,
    totalDevices: seed.total,
    ...(seed.status === 'LIVE' ? { energyTodayKwh: seed.energy, energyTrendPercent: seed.energyTrend } : {}),
    health: seed.status === 'LIVE' ? 'HEALTHY' : 'SETUP',
    alerts: seed.id === 'oceanic' ? 1 : seed.id === 'azure' ? 2 : 0,
    imageAssetId: `villa.${seed.id}.hero`,
    imagePosition: seed.position,
  })),
  statusCounts: { LIVE: 22, IN_SETUP: 6, PENDING: 4 },
  filters: {
    locations: ['Casablanca', 'Marrakech', 'Rabat', 'Tangier'],
    owners: seeds.map((seed) => seed.owner),
  },
  updatedAt: '2025-05-08T09:31:00.000Z',
};
