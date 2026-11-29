import { RepositoryError, type RoomConfiguration, type RoomConfiguratorSnapshot, type RoomDeviceCategory, type RoomDeviceRecord, type RoomDirectoryItem } from '../interfaces';

type MutableDevice = Omit<RoomDeviceRecord, 'capabilities' | 'ownerCommands'> & { capabilities: string[]; ownerCommands: { code: string; label: string }[] };

const roomSeeds: RoomDirectoryItem[] = [
  { id: 'room-master-suite', name: 'Master Suite', type: 'Primary Bedroom', floor: 'Floor 2', zone: 'Private', areaSquareMetres: 42, deviceCount: 12, health: 'HEALTHY', imageAssetId: 'room.master-suite.hero', imagePosition: 0 },
  { id: 'room-grand-salon', name: 'Grand Salon', type: 'Living Room', floor: 'Floor 2', zone: 'Social', areaSquareMetres: 68, deviceCount: 10, health: 'HEALTHY', imageAssetId: 'room.grand-salon.hero', imagePosition: 1 },
  { id: 'room-dining', name: 'Dining Room', type: 'Dining', floor: 'Floor 2', zone: 'Social', areaSquareMetres: 34, deviceCount: 7, health: 'HEALTHY', imageAssetId: 'room.dining.hero', imagePosition: 2 },
  { id: 'room-kitchen', name: 'Kitchen', type: 'Kitchen', floor: 'Floor 2', zone: 'Service', areaSquareMetres: 30, deviceCount: 9, health: 'ATTENTION', imageAssetId: 'room.kitchen.hero', imagePosition: 3 },
  { id: 'room-pool-terrace', name: 'Pool Terrace', type: 'Outdoor', floor: 'Floor 1', zone: 'Leisure', areaSquareMetres: 86, deviceCount: 8, health: 'HEALTHY', imageAssetId: 'room.pool-terrace.hero', imagePosition: 4 },
  { id: 'room-guest-suite', name: 'Guest Suite', type: 'Bedroom', floor: 'Floor 1', zone: 'Guest', areaSquareMetres: 36, deviceCount: 6, health: 'HEALTHY', imageAssetId: 'room.guest-suite.hero', imagePosition: 5 },
  { id: 'room-garage', name: 'Garage', type: 'Garage', floor: 'Floor 1', zone: 'Service', areaSquareMetres: 54, deviceCount: 5, health: 'ATTENTION', imageAssetId: 'room.garage.hero', imagePosition: 6 },
  { id: 'room-office', name: 'Office', type: 'Workspace', floor: 'Floor 1', zone: 'Private', areaSquareMetres: 24, deviceCount: 6, health: 'HEALTHY', imageAssetId: 'room.office.hero', imagePosition: 7 },
];

const baseConfiguration: RoomConfiguration = {
  targetTemperature: 22, targetHumidity: 50, fanSpeed: 'Auto', climateMode: 'Cool',
  defaultLightingScene: 'Relax', dimLevel: 60, accentLights: true, nightLights: false,
  accessLevel: 'Private', doorLockPolicy: 'Auto Lock', occupancyVisibility: 'Restricted', guestAccess: true,
  morningTime: '07:00', dayTime: '12:00', eveningTime: '19:00', nightTime: '23:00',
  notes: 'Keep curtains closed in the afternoon to maintain comfort. Preferred pillow type: memory foam.',
};

const configurations = new Map<string, RoomConfiguration>(roomSeeds.map((room, index) => [room.id, {
  ...baseConfiguration,
  targetTemperature: 22 + (index % 3),
  targetHumidity: 45 + (index % 3) * 5,
  defaultLightingScene: index % 3 === 1 ? 'Bright' : index % 3 === 2 ? 'Reading' : 'Relax',
  accessLevel: room.zone === 'Service' ? 'Staff only' : room.zone === 'Social' ? 'Shared' : 'Private',
  guestAccess: room.zone !== 'Service',
  notes: room.id === 'room-master-suite' ? baseConfiguration.notes : `${room.name} operational defaults are reviewed by the deployment team.`,
}]));

const definitions: readonly {
  type: string; category: RoomDeviceCategory; model: string; code: string; capabilities: readonly string[];
  ownerControl: RoomDeviceRecord['ownerControl']; commands: readonly { code: string; label: string }[];
}[] = [
  { type: 'Smart Thermostat', category: 'Climate', model: 'Aura Thermostat Pro', code: 'CH-TH410', capabilities: ['Temperature reading', 'Humidity reading', 'Setpoint'], ownerControl: 'READ_ONLY', commands: [{ code: 'READ_STATE', label: 'Read temperature' }] },
  { type: 'AC Controller', category: 'Climate', model: 'Climate Bridge 300', code: 'CH-AC300', capabilities: ['Cooling', 'Heating', 'Fan control'], ownerControl: 'LIMITED', commands: [{ code: 'SET_TEMPERATURE', label: 'Set temperature' }, { code: 'SET_MODE', label: 'Set mode' }] },
  { type: 'Ceiling Light Controller', category: 'Lighting', model: 'Luma Relay 4', code: 'CH-LR400', capabilities: ['On/off', 'Dimming', 'Energy metering'], ownerControl: 'ALLOWED', commands: [{ code: 'TURN_ON', label: 'Turn on' }, { code: 'TURN_OFF', label: 'Turn off' }, { code: 'SET_BRIGHTNESS', label: 'Set brightness' }] },
  { type: 'LED Controller', category: 'Lighting', model: 'Luma RGBW', code: 'CH-LED8', capabilities: ['Dimming', 'Color temperature', 'Scenes'], ownerControl: 'LIMITED', commands: [{ code: 'TURN_ON', label: 'Turn on' }, { code: 'TURN_OFF', label: 'Turn off' }, { code: 'SET_SCENE', label: 'Set scene' }] },
  { type: 'Smart Door Lock', category: 'Security & Sensors', model: 'Secure Lock 220', code: 'CH-SL220', capabilities: ['Deadbolt state', 'Access events', 'Remote lock'], ownerControl: 'LIMITED', commands: [{ code: 'LOCK', label: 'Lock' }, { code: 'UNLOCK', label: 'Unlock' }] },
  { type: 'Motion Detector', category: 'Security & Sensors', model: 'Sense Motion Mini', code: 'CH-MD110', capabilities: ['Motion events', 'Tamper state'], ownerControl: 'NONE', commands: [] },
  { type: 'Presence Sensor', category: 'Security & Sensors', model: 'Sense Presence 360', code: 'CH-PS360', capabilities: ['Presence', 'Occupancy zones'], ownerControl: 'NONE', commands: [] },
  { type: 'Window Contact', category: 'Security & Sensors', model: 'Sense Contact', code: 'CH-WC100', capabilities: ['Open/closed state', 'Tamper state'], ownerControl: 'READ_ONLY', commands: [{ code: 'READ_STATE', label: 'View state' }] },
  { type: 'Water Leak Sensor', category: 'Safety', model: 'Aqua Guard', code: 'CH-WL200', capabilities: ['Leak detection', 'Battery state'], ownerControl: 'NONE', commands: [] },
  { type: 'Smoke Detector', category: 'Safety', model: 'SafeAir Smoke', code: 'CH-SM300', capabilities: ['Smoke alarm', 'Heat alarm', 'Self-test status'], ownerControl: 'READ_ONLY', commands: [{ code: 'READ_STATE', label: 'View safety state' }] },
  { type: 'Air Quality Monitor', category: 'Comfort', model: 'AirSense Pro', code: 'CH-AQ500', capabilities: ['CO₂', 'VOC', 'PM2.5'], ownerControl: 'READ_ONLY', commands: [{ code: 'READ_STATE', label: 'View air quality' }] },
  { type: 'Curtain Controller', category: 'Comfort', model: 'Drape Drive S2', code: 'CH-CC210', capabilities: ['Open/close', 'Position', 'Obstruction state'], ownerControl: 'LIMITED', commands: [{ code: 'OPEN', label: 'Open' }, { code: 'CLOSE', label: 'Close' }, { code: 'SET_POSITION', label: 'Set position' }] },
];

const ownerAccessDeviceIds: Readonly<Record<string, string>> = {
  'room-master-suite-2': 'instance-room-master-suite-2',
};

function allocatedDevice(definition: (typeof definitions)[number], room: RoomDirectoryItem, index: number): MutableDevice {
  const key = `${room.id}-${index + 1}`;
  return {
    id: `device-record-${key}`, deviceType: definition.type, category: definition.category,
    catalogItemId: `catalog-${definition.code.toLowerCase()}`, modelId: `model-${definition.code.toLowerCase()}`,
    modelName: definition.model, modelCode: definition.code, capabilities: [...definition.capabilities],
    inventoryAvailable: 0, inventoryCondition: index % 7 === 0 ? 'REFURBISHED' : 'NEW',
    inventoryItemId: `inventory-${key}`, serialNumber: `${definition.code.replace('CH-', '')}-${String(index + 101).padStart(4, '0')}`,
    deviceInstanceId: `instance-${key}`, ...(ownerAccessDeviceIds[key] ? { ownerAccessDeviceInstanceId: ownerAccessDeviceIds[key] } : {}), assignedRoomId: room.id, assignedRoomName: room.name,
    runtimeStatus: room.health === 'OFFLINE' ? 'OFFLINE' : room.health === 'ATTENTION' && index === 0 ? 'DEGRADED' : 'ONLINE',
    ownerControl: definition.ownerControl, ownerCommands: definition.commands.map((command) => ({ ...command })),
  };
}

function createInitialDevices(): MutableDevice[] {
  const devices: MutableDevice[] = [];
  for (const room of roomSeeds) {
    const count = room.deviceCount;
    for (let index = 0; index < count; index += 1) devices.push(allocatedDevice(definitions[index % definitions.length]!, room, index));
  }
  const lock = definitions[4]!;
  devices.push({ id: 'candidate-spare-lock', deviceType: lock.type, category: lock.category, catalogItemId: 'catalog-spare-lock', modelId: 'model-spare-lock', modelName: lock.model, modelCode: lock.code, capabilities: [...lock.capabilities], inventoryAvailable: 1, inventoryCondition: 'NEW', runtimeStatus: 'UNPAIRED', ownerControl: lock.ownerControl, ownerCommands: lock.commands.map((command) => ({ ...command })) });
  const leak = definitions[8]!;
  devices.push({ id: 'candidate-leak-no-stock', deviceType: leak.type, category: leak.category, catalogItemId: 'catalog-spare-leak', modelId: 'model-spare-leak', modelName: leak.model, modelCode: leak.code, capabilities: [...leak.capabilities], inventoryAvailable: 0, inventoryCondition: 'NEW', runtimeStatus: 'UNPAIRED', ownerControl: leak.ownerControl, ownerCommands: [] });
  devices.push({ id: 'candidate-security-camera', deviceType: 'Security Camera', category: 'Security & Sensors', catalogItemId: 'catalog-camera', modelId: 'model-camera', modelName: 'Vista Secure Indoor', modelCode: 'CH-CAM210', capabilities: ['Live view', 'Privacy shutter', 'Motion events'], inventoryAvailable: 2, inventoryCondition: 'NEW', runtimeStatus: 'UNPAIRED', ownerControl: 'READ_ONLY', ownerCommands: [{ code: 'VIEW_STREAM', label: 'View live camera' }] });
  return devices;
}

const automationsByRoom = new Map(roomSeeds.map((room) => [room.id, [
  { id: `${room.id}-auto-1`, name: 'Comfort arrival', trigger: 'Presence detected after 17:00', action: 'Set Relax scene and 22 °C', enabled: true },
  { id: `${room.id}-auto-2`, name: 'Night privacy', trigger: 'Night schedule at 23:00', action: 'Close curtains and enable night lights', enabled: true },
  { id: `${room.id}-auto-3`, name: 'Air quality assist', trigger: 'CO₂ above 900 ppm', action: 'Notify staff and increase ventilation', enabled: room.id !== 'room-garage' },
  { id: `${room.id}-auto-4`, name: 'Vacancy energy guard', trigger: 'No presence for 45 minutes', action: 'Turn lights off and set climate Eco', enabled: true },
] ]));

const activityByRoom = new Map(roomSeeds.map((room) => [room.id, [
  { id: `${room.id}-activity-1`, time: 'Today, 10:15', event: 'Configuration reviewed', source: room.name, actor: 'Admin' },
  { id: `${room.id}-activity-2`, time: 'Today, 09:42', event: 'Automation executed', source: 'Comfort arrival', actor: 'System' },
  { id: `${room.id}-activity-3`, time: 'Today, 08:33', event: 'Device heartbeat received', source: 'Climate Bridge 300', actor: 'System' },
  { id: `${room.id}-activity-4`, time: 'Yesterday, 22:18', event: 'Owner permission evaluated', source: 'Policy service', actor: 'System' },
] ]));

export function createMockRoomConfiguratorStore() {
  let rooms = structuredClone(roomSeeds);
  const config = new Map(Array.from(configurations, ([key, value]) => [key, structuredClone(value)]));
  const devices = structuredClone(createInitialDevices());
  const automations = new Map(Array.from(automationsByRoom, ([key, value]) => [key, structuredClone(value)]));

  const snapshot = (rawRoomId: string): RoomConfiguratorSnapshot => {
    const targetRoomId = rawRoomId.includes('?roomId=') ? decodeURIComponent(rawRoomId.split('?roomId=')[1]!) : rawRoomId;
    const isKnownProperty = rawRoomId.startsWith('azure') || rawRoomId.startsWith('house-oceanic') || rawRoomId.startsWith('1') || rawRoomId.includes('house');
    const room = rooms.find((candidate) => candidate.id === targetRoomId || candidate.id === rawRoomId) ?? (isKnownProperty ? rooms[0]! : undefined);
    if (!room) throw new RepositoryError('NOT_FOUND', 'Room configurator details were not found.');
    const configuration = config.get(room.id) ?? configurations.get('room-master-suite')!;
    if (!configuration) throw new RepositoryError('NOT_FOUND', 'Room configuration was not found.');
    const visibleDevices = devices.filter((device) => !device.assignedRoomId || device.assignedRoomId === room.id);
    return structuredClone({
      property: { id: 'azure', name: 'Villa Azure', imageAssetId: 'property.villa-azure.hero', imagePosition: 4, ownerAccessUserId: 'user-karim-bennani', ownerAccessHouseId: 'azure' },
      floors: ['Floor 2', 'Floor 1'].map((name) => ({ name, rooms: rooms.filter((item) => item.floor === name) })),
      room, ownerAccessRoomId: room.id, configuration,
      activePresets: [
        { id: 'climate', label: 'Climate', value: `${configuration.climateMode} · ${configuration.targetTemperature.toFixed(1)} °C`, active: true },
        { id: 'lighting', label: 'Lighting', value: configuration.defaultLightingScene, active: true },
        { id: 'blinds', label: 'Blinds', value: '50% Open', active: true },
        { id: 'audio', label: 'Audio', value: 'Soft Background', active: false },
        { id: 'scent', label: 'Scent', value: 'Sea Breeze', active: true },
      ],
      devices: visibleDevices,
      automations: automations.get(room.id) ?? [],
      activities: activityByRoom.get(room.id) ?? [],
      updatedAt: '2026-08-13T20:15:00.000Z',
    } satisfies RoomConfiguratorSnapshot);
  };

  return {
    getSnapshot: snapshot,
    saveConfiguration(roomId: string, configuration: RoomConfiguration) {
      snapshot(roomId); config.set(roomId, structuredClone(configuration)); return snapshot(roomId);
    },
    allocateDevice(rawRoomId: string, deviceRecordId: string) {
      const roomId = rawRoomId.includes('?roomId=') ? decodeURIComponent(rawRoomId.split('?roomId=')[1]!) : rawRoomId;
      const room = rooms.find((candidate) => candidate.id === roomId) ?? rooms[0];
      if (!room) throw new RepositoryError('NOT_FOUND', 'Room was not found.');
      const index = devices.findIndex((candidate) => candidate.id === deviceRecordId);
      const device = devices[index];
      if (!device) throw new RepositoryError('NOT_FOUND', 'Device allocation candidate was not found.');
      if (device.assignedRoomId && device.assignedRoomId !== room.id) throw new RepositoryError('CONFLICT', 'This physical device is already assigned.');
      if (device.inventoryAvailable < 1 && !device.assignedRoomId) throw new RepositoryError('VALIDATION', 'No warehouse stock is available for this model.');
      devices[index] = { ...device, inventoryAvailable: Math.max(0, device.inventoryAvailable - 1), inventoryItemId: `inventory-${device.id}-allocated`, serialNumber: `${device.modelCode.replace('CH-', '')}-A001`, deviceInstanceId: `instance-${device.id}-allocated`, assignedRoomId: room.id, assignedRoomName: room.name, runtimeStatus: 'ONLINE' };
      rooms = rooms.map((candidate) => candidate.id === room.id ? { ...candidate, deviceCount: candidate.deviceCount + 1 } : candidate);
      return snapshot(rawRoomId);
    },
    unassignDevice(rawRoomId: string, deviceRecordId: string) {
      const roomId = rawRoomId.includes('?roomId=') ? decodeURIComponent(rawRoomId.split('?roomId=')[1]!) : rawRoomId;
      const index = devices.findIndex((candidate) => candidate.id === deviceRecordId);
      const device = devices[index];
      if (!device) throw new RepositoryError('NOT_FOUND', 'The selected room assignment was not found.');
      devices[index] = { id: device.id, deviceType: device.deviceType, category: device.category, catalogItemId: device.catalogItemId, modelId: device.modelId, modelName: device.modelName, modelCode: device.modelCode, capabilities: [...device.capabilities], inventoryAvailable: device.inventoryAvailable + 1, inventoryCondition: device.inventoryCondition, runtimeStatus: 'UNPAIRED', ownerControl: device.ownerControl, ownerCommands: device.ownerCommands.map((command) => ({ ...command })) };
      if (roomId) {
        rooms = rooms.map((candidate) => candidate.id === roomId ? { ...candidate, deviceCount: Math.max(0, candidate.deviceCount - 1) } : candidate);
      }
      return snapshot(rawRoomId);
    },
    toggleAutomation(roomId: string, automationId: string, enabled: boolean) {
      snapshot(roomId);
      const rows = automations.get(roomId) ?? [];
      if (!rows.some((row) => row.id === automationId)) throw new RepositoryError('NOT_FOUND', 'Automation was not found.');
      automations.set(roomId, rows.map((row) => row.id === automationId ? { ...row, enabled } : row));
      return snapshot(roomId);
    },
  };
}
