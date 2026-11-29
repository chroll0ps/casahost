import type { PropertyDetailsSnapshot, PropertyDetailsImagePosition } from '../interfaces';

type PropertySeed = {
  readonly id: string;
  readonly aliases: readonly string[];
  readonly name: string;
  readonly code: string;
  readonly owner: string;
  readonly ownerUserId: string;
  readonly city: string;
  readonly position: PropertyDetailsImagePosition;
  readonly online: number;
  readonly total: number;
  readonly energy: number;
};

const seeds: readonly PropertySeed[] = [
  { id: 'house-villa-oceanic', aliases: ['oceanic', 'villa-oceanic'], name: 'Villa Oceanic', code: 'VH-0021', owner: 'Youssef Benkirane', ownerUserId: 'user-youssef-benkirane', city: 'Casablanca, Morocco', position: 1, online: 38, total: 42, energy: 22.4 },
  { id: 'house-villa-noor', aliases: ['noor', 'villa-noor'], name: 'Villa Noor', code: 'VH-0018', owner: 'Fatima Zahra', ownerUserId: 'user-fatima-zahra', city: 'Marrakech, Morocco', position: 0, online: 42, total: 45, energy: 28.4 },
  { id: 'atlas-view', aliases: [], name: 'Villa Atlas View', code: 'VH-0033', owner: 'Amina El Idrissi', ownerUserId: 'user-amina-el-idrissi', city: 'Marrakech, Morocco', position: 2, online: 35, total: 40, energy: 15.2 },
  { id: 'palmier', aliases: [], name: 'Villa Palmier', code: 'VH-0048', owner: 'Hicham Aboui', ownerUserId: 'user-hicham-aboui', city: 'Rabat, Morocco', position: 3, online: 29, total: 32, energy: 11.8 },
  { id: 'azure', aliases: [], name: 'Villa Azure', code: 'VH-0056', owner: 'Karim Bennani', ownerUserId: 'user-karim-bennani', city: 'Tangier, Morocco', position: 4, online: 31, total: 35, energy: 13.1 },
] as const;

const equipment: PropertyDetailsSnapshot['installedEquipment'] = [
  { instanceId: 'device-ac-ms-001', displayName: 'Master Suite AC', runtimeStatus: 'ONLINE', installedDate: '12 Aug 2026', roomId: 'room-master-suite', roomName: 'Master Suite', catalogItemId: 'catalog-ac', modelId: 'model-ac-controller', modelName: 'AC Controller', modelCode: 'CH-AC300', inventoryItemId: 'inventory-ac-001', inventorySerial: 'AC-0001', inventoryCondition: 'NEW', ownerAccess: 'ALLOWED', allowedCommands: [{ code: 'VIEW_STATUS', label: 'View status' }, { code: 'SET_TEMPERATURE', label: 'Set temperature' }, { code: 'SET_MODE', label: 'Set mode' }] },
  { instanceId: 'device-temp-ms-001', displayName: 'Master Suite Temperature', runtimeStatus: 'ONLINE', installedDate: '12 Aug 2026', roomId: 'room-master-suite', roomName: 'Master Suite', catalogItemId: 'catalog-temp', modelId: 'model-temperature-sensor', modelName: 'Temperature Sensor', modelCode: 'CH-TS100', inventoryItemId: 'inventory-temp-001', inventorySerial: 'TS-0001', inventoryCondition: 'NEW', ownerAccess: 'READ_ONLY', allowedCommands: [{ code: 'READ_STATE', label: 'Read temperature' }, { code: 'READ_EVENTS', label: 'Read events' }] },
  { instanceId: 'device-lock-entry-001', displayName: 'Main Entrance Lock', runtimeStatus: 'ONLINE', installedDate: '18 Jun 2026', roomId: 'room-entrance', roomName: 'Entrance', catalogItemId: 'catalog-lock', modelId: 'model-smart-lock', modelName: 'Secure Smart Lock', modelCode: 'CH-SL220', inventoryItemId: 'inventory-lock-014', inventorySerial: 'SL-0142', inventoryCondition: 'NEW', ownerAccess: 'ALLOWED', allowedCommands: [{ code: 'VIEW_STATUS', label: 'View status' }, { code: 'LOCK', label: 'Lock' }, { code: 'UNLOCK', label: 'Unlock' }] },
  { instanceId: 'device-gateway-001', displayName: 'Property Gateway', runtimeStatus: 'ONLINE', installedDate: '12 Jan 2024', roomId: 'room-utility', roomName: 'Utility Room', catalogItemId: 'catalog-gateway', modelId: 'model-property-gateway', modelName: 'CASAHOST Gateway', modelCode: 'CH-GW320', inventoryItemId: 'inventory-gateway-021', inventorySerial: 'GW-0021', inventoryCondition: 'NEW', ownerAccess: 'DENIED', allowedCommands: [] },
];

function snapshotFor(seed: PropertySeed): PropertyDetailsSnapshot {
  const setup = seed.id === 'azure';
  const factor = seed.position;
  return {
    property: { id: seed.id, name: seed.name, code: seed.code, lifecycleStatus: setup ? 'IN_SETUP' : 'LIVE', ownerName: seed.owner, ...(seed.position < 3 ? { ownerTier: 'VIP' as const } : {}), location: seed.city, contractTier: setup ? 'Deployment' : 'Premium', rooms: 4 + factor, onlineDevices: seed.online, totalDevices: seed.total, gatewayStatus: setup ? 'ATTENTION' : 'HEALTHY', servicePlan: setup ? 'Deployment Care' : 'Premium Care', imageAssetId: `villa.${seed.id}.hero`, imagePosition: seed.position },
    kpis: [
      { id: 'ONLINE_DEVICES', label: 'Online Devices', value: String(seed.online), detail: `${Math.round(seed.online / seed.total * 100)}% of ${seed.total} devices`, health: 'HEALTHY', points: [2, 4, 3, 7, 5, 9, 6, 10] },
      { id: 'ACTIVE_ALERTS', label: 'Active Alerts', value: seed.id === 'oceanic' ? '1' : '3', detail: 'View alerts', health: 'ATTENTION', points: [2, 5, 3, 6, 4, 8, 5, 6] },
      { id: 'ENERGY_TODAY', label: 'Energy Today', value: seed.energy.toFixed(1), detail: 'kWh · 8.4% vs yesterday', health: 'HEALTHY', points: [1, 2, 1, 5, 2, 7, 3, 8] },
      { id: 'AUTOMATION_RULES', label: 'Automation Rules', value: '12', detail: '8 active · 4 scheduled', health: 'HEALTHY', points: [1, 2, 2, 4, 3, 7, 2, 6] },
    ],
    energyUsage: { totalKwh: seed.energy, comparisonPercent: -8.4, categories: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], current: [16, 28, 21, 44, 12, 2, 0], previous: [29, 39, 32, 27, 45, 36, 30] },
    activities: [
      { id: 'a1', time: 'Today, 10:15', event: 'Device online', source: 'Smart Plug – Kitchen', actor: 'System' },
      { id: 'a2', time: 'Today, 09:42', event: 'Automation executed', source: 'Sunset Lighting', actor: 'System' },
      { id: 'a3', time: 'Today, 08:33', event: 'Energy threshold alert', source: 'Energy Monitor', actor: 'System' },
      { id: 'a4', time: 'Today, 07:21', event: 'Device offline', source: 'AC Unit – Master Bed', actor: 'System' },
      { id: 'a5', time: 'Yesterday, 22:18', event: 'Firmware updated', source: 'Gateway v3.2.1', actor: 'System' },
    ],
    telemetry: [
      { label: 'Indoor temperature', value: '23.6', unit: '°C', state: 'Comfort range' },
      { label: 'Current load', value: '2.48', unit: 'kW', state: 'Normal' },
      { label: 'Solar battery', value: '76', unit: '%', state: 'Charging' },
      { label: 'Water reserve', value: '85', unit: '%', state: 'Normal' },
    ],
    rooms: [
      { id: 'room-master-suite', name: 'Master Suite', floor: 'Floor 2', deviceCount: 2, health: 'HEALTHY' },
      { id: 'room-entrance', name: 'Entrance', floor: 'Ground floor', deviceCount: 1, health: 'HEALTHY' },
      { id: 'room-utility', name: 'Utility Room', floor: 'Ground floor', deviceCount: 1, health: 'HEALTHY' },
      { id: 'room-kitchen', name: 'Kitchen', floor: 'Ground floor', deviceCount: 8, health: 'ATTENTION' },
    ],
    gateway: { displayName: 'Property Gateway', status: setup ? 'ATTENTION' : 'HEALTHY', firmware: 'v3.2.1', lastHeartbeat: '48 seconds ago', signalQuality: 'Strong · 92%', connectedDevices: seed.online },
    installedEquipment: equipment.map((item) => ({ ...item })),
    owner: { userId: seed.ownerUserId, name: seed.owner, email: `${seed.owner.toLowerCase().replaceAll(' ', '.')}@email.com`, phone: '+212 6 12 34 56 78', ...(seed.position < 3 ? { tier: 'VIP' as const } : {}) },
    alerts: [
      { id: 'alert-1', severity: 'CRITICAL', title: 'Living Room Temperature High', time: 'Today, 09:42', detail: '28.6°C' },
      { id: 'alert-2', severity: 'WARNING', title: 'Pool Pump Offline', time: 'Today, 07:21' },
      { id: 'alert-3', severity: 'INFO', title: 'Energy Usage Threshold', time: 'Yesterday, 22:10', detail: '80% of daily limit' },
    ],
    readiness: { percent: setup ? 78 : 96, checks: [{ label: 'Devices Online', value: `${seed.online} / ${seed.total}`, complete: seed.online === seed.total }, { label: 'Automations', value: '12 / 14', complete: true }, { label: 'Alerts Configured', value: '7 / 8', complete: true }, { label: 'Maintenance', value: 'Up to date', complete: true }] },
    updatedAt: '2026-08-13T09:31:00.000Z',
  };
}

export const mockPropertyDetailsSnapshots = seeds.map((seed) => ({ seed, snapshot: snapshotFor(seed) }));

export function findMockPropertyDetailsSnapshot(houseId: string): PropertyDetailsSnapshot | undefined {
  const match = mockPropertyDetailsSnapshots.find(({ seed }) => seed.id === houseId || seed.aliases.includes(houseId));
  return match ? structuredClone(match.snapshot) : undefined;
}
