import type { DeviceCategory } from '../../types/domain';
import {
  RepositoryError,
  type AllocateInventoryUnitInput,
  type DeviceInventoryDashboardFilters,
  type DeviceInventoryDashboardSnapshot,
  type InventoryCatalogModel,
  type InventoryInstalledInstance,
  type InventoryOperationalStatus,
  type InventoryPhysicalUnit,
  type RegisterInventoryDeviceInput,
} from '../interfaces';

const timestamp = '2026-08-14T09:30:00.000Z';
const statuses: readonly InventoryOperationalStatus[] = ['AVAILABLE', 'RESERVED', 'ALLOCATED', 'ATTENTION', 'RMA', 'RETIRED'];

export const inventoryProperties = [
  { id: 'villa-azure', name: 'Villa Azure', rooms: [{ id: 'room-master-suite', name: 'Master Suite' }, { id: 'room-grand-salon', name: 'Grand Salon' }, { id: 'room-kitchen', name: 'Kitchen' }] },
  { id: 'villa-noor', name: 'Villa Noor', rooms: [{ id: 'room-noor-entry', name: 'Main Entry' }, { id: 'room-noor-bedroom', name: 'Primary Bedroom' }] },
  { id: 'villa-oceanic', name: 'Villa Oceanic', rooms: [{ id: 'room-oceanic-salon', name: 'Living Room' }, { id: 'room-oceanic-utility', name: 'Utility Room' }] },
] as const;

type ModelSeed = Omit<InventoryCatalogModel, 'id' | 'catalogItemId' | 'imageAssetId' | 'imagePosition'>;
const modelSeeds: readonly ModelSeed[] = [
  { displayName: 'Smart Door Lock', manufacturer: 'Casahost Secure', modelCode: 'CH-DL100', category: 'SECURITY', connectivity: ['WIFI', 'MATTER'], powerType: '4 × AA battery', suitableRoomTypes: ['Main Door', 'Bedroom'], capabilities: ['Lock state', 'Access events', 'Remote lock'], commandCodes: ['READ_STATE', 'READ_EVENTS', 'LOCK', 'UNLOCK'], controlMode: 'CONTROLLABLE', securitySensitivity: 'CRITICAL', firmwareCompatibility: 'Gateway 2.4+ · firmware 4.8.x', lowStockThreshold: 2 },
  { displayName: 'Smart Thermostat', manufacturer: 'Casahost Climate', modelCode: 'CH-TH200', category: 'CLIMATE', connectivity: ['WIFI', 'MATTER'], powerType: '24V wired', suitableRoomTypes: ['Living Room', 'Bedroom'], capabilities: ['Temperature', 'Humidity', 'Setpoint'], commandCodes: ['READ_STATE', 'SET_TEMPERATURE', 'SET_MODE'], controlMode: 'CONTROLLABLE', securitySensitivity: 'STANDARD', firmwareCompatibility: 'Gateway 2.2+ · firmware 3.6.x', lowStockThreshold: 2 },
  { displayName: 'AC Controller', manufacturer: 'Casahost Climate', modelCode: 'CH-AC300', category: 'CLIMATE', connectivity: ['WIFI'], powerType: 'USB-C mains', suitableRoomTypes: ['Bedroom', 'Living Room'], capabilities: ['Climate state', 'Fan speed', 'Swing'], commandCodes: ['READ_STATE', 'SET_TEMPERATURE', 'SET_FAN_SPEED', 'SET_SWING'], controlMode: 'CONTROLLABLE', securitySensitivity: 'STANDARD', firmwareCompatibility: 'Gateway 2.1+ · firmware 5.1.x', lowStockThreshold: 2 },
  { displayName: 'Ceiling Light Controller', manufacturer: 'Casahost Lumière', modelCode: 'CH-LC100', category: 'LIGHTING', connectivity: ['ZIGBEE'], powerType: 'Hardwired 230V', suitableRoomTypes: ['Living Room', 'Dining Room'], capabilities: ['Power', 'Dimming'], commandCodes: ['READ_STATE', 'TURN_ON', 'TURN_OFF', 'SET_BRIGHTNESS'], controlMode: 'CONTROLLABLE', securitySensitivity: 'STANDARD', firmwareCompatibility: 'Gateway 2.0+ · Zigbee stack 3.0', lowStockThreshold: 3 },
  { displayName: 'Accent LED Controller', manufacturer: 'Casahost Lumière', modelCode: 'CH-LS200', category: 'LIGHTING', connectivity: ['WIFI'], powerType: '12V DC', suitableRoomTypes: ['Bedroom', 'Living Room'], capabilities: ['Power', 'Brightness', 'Scenes'], commandCodes: ['READ_STATE', 'TURN_ON', 'TURN_OFF', 'SET_BRIGHTNESS'], controlMode: 'CONTROLLABLE', securitySensitivity: 'STANDARD', firmwareCompatibility: 'Gateway 2.0+ · firmware 2.9.x', lowStockThreshold: 2 },
  { displayName: 'Motion Detector', manufacturer: 'Casahost Sense', modelCode: 'CH-MD100', category: 'SECURITY', connectivity: ['ZIGBEE'], powerType: 'CR123A battery', suitableRoomTypes: ['Hallway', 'Entry'], capabilities: ['Motion events', 'Battery state'], commandCodes: ['READ_STATE', 'READ_EVENTS'], controlMode: 'READ_ONLY', securitySensitivity: 'SENSITIVE', firmwareCompatibility: 'Gateway 2.0+ · Zigbee stack 3.0', lowStockThreshold: 2 },
  { displayName: 'Presence Sensor', manufacturer: 'Casahost Sense', modelCode: 'CH-PS120', category: 'SENSORS', connectivity: ['ZIGBEE'], powerType: 'USB-C mains', suitableRoomTypes: ['Living Room', 'Office'], capabilities: ['Presence', 'Occupancy trend'], commandCodes: ['READ_STATE', 'READ_EVENTS'], controlMode: 'READ_ONLY', securitySensitivity: 'SENSITIVE', firmwareCompatibility: 'Gateway 2.3+ · firmware 1.8.x', lowStockThreshold: 2 },
  { displayName: 'Window Contact Sensor', manufacturer: 'Casahost Secure', modelCode: 'CH-WS100', category: 'SECURITY', connectivity: ['ZIGBEE'], powerType: 'CR2032 battery', suitableRoomTypes: ['Windows', 'Bedroom'], capabilities: ['Open state', 'Tamper events'], commandCodes: ['READ_STATE', 'READ_EVENTS'], controlMode: 'READ_ONLY', securitySensitivity: 'SENSITIVE', firmwareCompatibility: 'Gateway 2.0+ · Zigbee stack 3.0', lowStockThreshold: 3 },
  { displayName: 'Water Leak Sensor', manufacturer: 'Casahost Safe', modelCode: 'CH-WL100', category: 'SAFETY', connectivity: ['ZIGBEE'], powerType: 'CR123A battery', suitableRoomTypes: ['Kitchen', 'Bathroom'], capabilities: ['Leak state', 'Safety alert'], commandCodes: ['READ_STATE', 'READ_EVENTS'], controlMode: 'READ_ONLY', securitySensitivity: 'SENSITIVE', firmwareCompatibility: 'Gateway 2.0+ · firmware 2.4.x', lowStockThreshold: 2 },
  { displayName: 'Smoke Detector', manufacturer: 'Casahost Safe', modelCode: 'CH-SD100', category: 'SAFETY', connectivity: ['ZIGBEE'], powerType: '10-year battery', suitableRoomTypes: ['Hallway', 'Kitchen'], capabilities: ['Smoke alarm', 'Self-test state'], commandCodes: ['READ_STATE', 'READ_EVENTS'], controlMode: 'READ_ONLY', securitySensitivity: 'CRITICAL', firmwareCompatibility: 'Gateway 2.4+ · certified firmware 6.2.x', lowStockThreshold: 2 },
  { displayName: 'Air Quality Monitor', manufacturer: 'Casahost Air', modelCode: 'CH-AQ200', category: 'COMFORT', connectivity: ['WIFI'], powerType: 'USB-C mains', suitableRoomTypes: ['Living Room', 'Bedroom'], capabilities: ['CO₂', 'VOC', 'Humidity'], commandCodes: ['READ_STATE', 'READ_EVENTS'], controlMode: 'READ_ONLY', securitySensitivity: 'STANDARD', firmwareCompatibility: 'Gateway 2.2+ · firmware 3.4.x', lowStockThreshold: 2 },
  { displayName: 'Smart Curtain Module', manufacturer: 'Casahost Motion', modelCode: 'CH-CU100', category: 'COMFORT', connectivity: ['WIFI', 'MATTER'], powerType: 'Hardwired 230V', suitableRoomTypes: ['Bedroom', 'Living Room'], capabilities: ['Position', 'Open/close', 'Stop'], commandCodes: ['READ_STATE', 'OPEN', 'CLOSE', 'STOP', 'SET_POSITION'], controlMode: 'CONTROLLABLE', securitySensitivity: 'STANDARD', firmwareCompatibility: 'Gateway 2.2+ · firmware 4.0.x', lowStockThreshold: 2 },
  { displayName: 'Gateway Hub', manufacturer: 'Casahost Core', modelCode: 'CH-GW100', category: 'GATEWAY', connectivity: ['ETHERNET', 'WIFI', 'ZIGBEE', 'MATTER'], powerType: '12V DC + backup', suitableRoomTypes: ['Utility Room'], capabilities: ['Gateway health', 'Network status', 'Firmware'], commandCodes: ['VIEW_STATUS', 'UPDATE_FIRMWARE', 'RESTART_GATEWAY'], controlMode: 'CONTROLLABLE', securitySensitivity: 'CRITICAL', firmwareCompatibility: 'Casahost Core 2.6.x', lowStockThreshold: 2 },
];

const modelImagePositions = [5, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 0] as const;
export const inventoryCatalogModels: readonly InventoryCatalogModel[] = modelSeeds.map((seed, index) => ({ ...seed, id: `model-${index + 1}`, catalogItemId: `catalog-${index + 1}`, imageAssetId: `device.inventory.${seed.modelCode.toLowerCase()}`, imagePosition: modelImagePositions[index] ?? index }));

function seedUnits(): InventoryPhysicalUnit[] {
  return inventoryCatalogModels.flatMap((model, modelIndex) => {
    const unitCount = modelIndex % 3 === 0 ? 4 : 3;
    return Array.from({ length: unitCount }, (_, unitIndex) => {
      const id = `unit-${modelIndex + 1}-${unitIndex + 1}`;
      let status: InventoryOperationalStatus = unitIndex === 0 ? 'AVAILABLE' : unitIndex === 1 ? 'ALLOCATED' : 'RESERVED';
      if ([7, 8, 9, 10].includes(modelIndex) && unitIndex === 0) status = 'ATTENTION';
      if (modelIndex === 9 && unitIndex === 2) status = 'RMA';
      const property = inventoryProperties[(modelIndex + unitIndex) % inventoryProperties.length] ?? inventoryProperties[0];
      const room = property.rooms[(modelIndex + unitIndex) % property.rooms.length] ?? property.rooms[0];
      return {
        id, modelId: model.id, serialNumber: `${model.modelCode.replace('CH-', '')}-${String(modelIndex + 1).padStart(2, '0')}${String(unitIndex + 1).padStart(3, '0')}`,
        condition: unitIndex === 2 ? 'REFURBISHED' : 'NEW', status, warehouseLocation: `WH-A${modelIndex % 4 + 1}-B${unitIndex + 1}`,
        batteryPercent: model.powerType.toLowerCase().includes('battery') ? Math.max(14, 91 - modelIndex * 4 - unitIndex * 11) : undefined,
        firmwareVersion: model.firmwareCompatibility.split('·').at(-1)?.trim().replace('x', String(unitIndex + 1)) ?? 'validated', pairingIntent: status === 'AVAILABLE' ? 'READY' : 'REQUESTED',
        ...(status === 'ALLOCATED' || status === 'RESERVED' ? { propertyId: property.id, roomId: room.id } : {}),
        ...(status === 'ALLOCATED' ? { deviceInstanceId: `instance-${modelIndex + 1}-${unitIndex + 1}` } : {}), updatedAt: timestamp,
      };
    });
  });
}

function createInstances(units: readonly InventoryPhysicalUnit[]): InventoryInstalledInstance[] {
  return units.flatMap((unit) => unit.status === 'ALLOCATED' && unit.deviceInstanceId && unit.propertyId && unit.roomId ? [{ id: unit.deviceInstanceId, inventoryUnitId: unit.id, modelId: unit.modelId, runtimeStatus: 'ONLINE' as const, propertyId: unit.propertyId, roomId: unit.roomId, lastSeenAt: timestamp }] : []);
}

const normalize = (value: string) => value.trim().toLocaleLowerCase();

export function createMockDeviceInventoryDashboardStore(initialState: 'SEEDED' | 'EMPTY' = 'SEEDED') {
  let units = initialState === 'EMPTY' ? [] : seedUnits();
  let instances = createInstances(units);
  const ownerPermissionRevision = 'owner-policy-revision-phase11-immutable';

  const buildSnapshot = (filters: DeviceInventoryDashboardFilters = {}): DeviceInventoryDashboardSnapshot => {
    const search = normalize(filters.search ?? '');
    const allCounts = (target: readonly InventoryPhysicalUnit[]) => Object.fromEntries(statuses.map((status) => [status, target.filter((unit) => unit.status === status).length])) as Record<InventoryOperationalStatus, number>;
    const records = inventoryCatalogModels.flatMap((model) => {
      const modelText = normalize(`${model.displayName} ${model.manufacturer} ${model.modelCode} ${model.category}`);
      if (filters.category && model.category !== filters.category) return [];
      const modelSearch = search && modelText.includes(search);
      const matchingUnits = units.filter((unit) => unit.modelId === model.id &&
        (!filters.propertyId || unit.propertyId === filters.propertyId) && (!filters.roomId || unit.roomId === filters.roomId) &&
        (!filters.status || unit.status === filters.status) && (!filters.condition || unit.condition === filters.condition) &&
        (!search || modelSearch || normalize(`${unit.serialNumber} ${unit.warehouseLocation} ${inventoryProperties.find((property) => property.id === unit.propertyId)?.name ?? ''}`).includes(search)));
      if (!matchingUnits.length) return [];
      return [{ model, units: matchingUnits, installedInstances: instances.filter((instance) => matchingUnits.some((unit) => unit.id === instance.inventoryUnitId)), counts: allCounts(matchingUnits) }];
    });
    const metrics = { totalUnits: units.length, available: units.filter((unit) => unit.status === 'AVAILABLE').length, ready: units.filter((unit) => unit.status === 'AVAILABLE' && unit.pairingIntent === 'READY').length, allocated: units.filter((unit) => unit.status === 'ALLOCATED').length, attention: units.filter((unit) => unit.status === 'ATTENTION' || unit.status === 'RMA' || (unit.batteryPercent ?? 100) <= 20).length };
    const categories = [...new Set(inventoryCatalogModels.map((model) => model.category))] as DeviceCategory[];
    const categoryTotals = categories.map((category) => { const models = inventoryCatalogModels.filter((model) => model.category === category); const categoryUnits = units.filter((unit) => models.some((model) => model.id === unit.modelId)); return { category, models: models.length, units: categoryUnits.length, available: categoryUnits.filter((unit) => unit.status === 'AVAILABLE').length }; });
    const lowStock = inventoryCatalogModels.flatMap((model) => { const remaining = units.filter((unit) => unit.modelId === model.id && unit.status === 'AVAILABLE').length; return remaining <= model.lowStockThreshold ? [{ modelId: model.id, displayName: model.displayName, modelCode: model.modelCode, remaining, threshold: model.lowStockThreshold, imagePosition: model.imagePosition }] : []; }).sort((a, b) => a.remaining - b.remaining).slice(0, 5);
    const validated = units.filter((unit) => Boolean(unit.firmwareVersion)).length;
    return structuredClone({ catalog: inventoryCatalogModels, records, allModelCount: inventoryCatalogModels.length, visibleUnitCount: records.reduce((sum, record) => sum + record.units.length, 0), metrics, categoryTotals, statusTotals: statuses.map((status) => ({ status, count: units.filter((unit) => unit.status === status).length })), properties: inventoryProperties, allocationReadiness: { percentage: Math.round(((validated + metrics.available + metrics.ready + metrics.allocated) / Math.max(1, units.length * 4)) * 100), firmwareValidated: validated, stockAvailable: metrics.available, pairReady: metrics.ready, clientReady: metrics.allocated }, lowStock, ownerPermissionRevision, updatedAt: timestamp });
  };

  const requireUnit = (unitId: string) => { const unit = units.find((candidate) => candidate.id === unitId); if (!unit) throw new RepositoryError('NOT_FOUND', 'Inventory unit was not found.'); return unit; };
  const updateUnit = (unitId: string, update: Partial<InventoryPhysicalUnit>) => { units = units.map((unit) => unit.id === unitId ? { ...unit, ...update, updatedAt: new Date().toISOString() } : unit); };

  return {
    getSnapshot: buildSnapshot,
    registerDevice(input: RegisterInventoryDeviceInput) {
      const serialNumber = input.serialNumber.trim().toUpperCase();
      if (!inventoryCatalogModels.some((model) => model.id === input.modelId)) throw new RepositoryError('VALIDATION', 'Choose a supported Casahost device model.');
      if (units.some((unit) => normalize(unit.serialNumber) === normalize(serialNumber))) throw new RepositoryError('CONFLICT', `Serial ${serialNumber} already exists. Search inventory or use a different serial.`);
      units = [...units, { id: `unit-${crypto.randomUUID()}`, modelId: input.modelId, serialNumber, condition: input.condition, status: 'AVAILABLE', warehouseLocation: input.warehouseLocation.trim(), firmwareVersion: 'Pending backend validation', pairingIntent: input.pairingIntent, updatedAt: new Date().toISOString() }];
      return buildSnapshot({});
    },
    reserveUnit(input: AllocateInventoryUnitInput) {
      const unit = requireUnit(input.unitId); if (unit.status !== 'AVAILABLE') throw new RepositoryError('CONFLICT', 'Only available warehouse units can be reserved.');
      const property = inventoryProperties.find((candidate) => candidate.id === input.propertyId); if (!property?.rooms.some((room) => room.id === input.roomId)) throw new RepositoryError('VALIDATION', 'Choose a room belonging to the selected property.');
      updateUnit(unit.id, { status: 'RESERVED', propertyId: input.propertyId, roomId: input.roomId, pairingIntent: 'REQUESTED' }); return buildSnapshot({});
    },
    releaseUnit(unitId: string) {
      const unit = requireUnit(unitId); if (unit.status !== 'RESERVED') throw new RepositoryError('VALIDATION', 'Only non-installed reservations can be released safely.');
      updateUnit(unit.id, { status: 'AVAILABLE', propertyId: undefined, roomId: undefined, pairingIntent: 'READY' }); return buildSnapshot({});
    },
    markAttention(unitId: string) {
      const unit = requireUnit(unitId); if (unit.status === 'ALLOCATED') throw new RepositoryError('VALIDATION', 'Installed units require the maintenance workflow.');
      updateUnit(unit.id, { status: 'ATTENTION' }); instances = instances.filter((instance) => instance.inventoryUnitId !== unit.id); return buildSnapshot({});
    },
  };
}
