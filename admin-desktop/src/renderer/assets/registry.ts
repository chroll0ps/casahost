export type AssetCategory = 'brand' | 'auth' | 'property' | 'room' | 'avatar' | 'device' | 'gateway' | 'kpi' | 'map' | 'plan';
export type AssetSourceState = 'available' | 'screenshot-embedded' | 'generated' | 'temporary';

export interface AssetRecord {
  readonly id: string;
  readonly entityId?: string;
  readonly category: AssetCategory;
  readonly intendedUse: string;
  readonly aspectRatio: string;
  readonly sourceState: AssetSourceState;
  readonly sourceNote: string;
}

export const assetRegistry = [
  { id: 'brand.casahost-mark', category: 'brand', intendedUse: 'Global navigation wordmark', aspectRatio: '1:1', sourceState: 'available', sourceNote: 'Small code-native mark recreated from all approved references.' },
  { id: 'auth.admin-login.hero', category: 'auth', intendedUse: 'Admin login luxury villa hero', aspectRatio: '4:5', sourceState: 'generated', sourceNote: 'Generated locally for Phase 5 to match the approved sunset villa composition without embedding interface pixels.' },
  { id: 'property.villa-noor.hero', entityId: 'villa-noor', category: 'property', intendedUse: 'Property cards and detail hero', aspectRatio: '16:10', sourceState: 'generated', sourceNote: 'Generated locally in the Phase 6 Moroccan villa contact sheet; first crop.' },
  { id: 'property.villa-oceanic.hero', entityId: 'villa-oceanic', category: 'property', intendedUse: 'Property cards and detail hero', aspectRatio: '16:10', sourceState: 'generated', sourceNote: 'Generated locally in the Phase 6 Moroccan villa contact sheet; second crop.' },
  { id: 'property.villa-atlas-view.hero', entityId: 'villa-atlas-view', category: 'property', intendedUse: 'Property cards and activation thumbnails', aspectRatio: '16:10', sourceState: 'generated', sourceNote: 'Generated locally in the Phase 6 Moroccan villa contact sheet; third crop.' },
  { id: 'property.villa-palmier.hero', entityId: 'villa-palmier', category: 'property', intendedUse: 'Property cards and operations thumbnails', aspectRatio: '16:10', sourceState: 'generated', sourceNote: 'Generated locally in the Phase 6 Moroccan villa contact sheet; fourth crop.' },
  { id: 'property.villa-azure.hero', entityId: 'villa-azure', category: 'property', intendedUse: 'Property cards and detail hero', aspectRatio: '16:10', sourceState: 'generated', sourceNote: 'Generated locally in the Phase 6 Moroccan villa contact sheet; fifth crop.' },
  { id: 'property.villa-sunset.thumb', entityId: 'villa-sunset', category: 'property', intendedUse: 'Upcoming activation thumbnail', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Reuses the first generated contact-sheet crop until the property detail phase establishes a larger hero.' },
  { id: 'room.master-suite.hero', entityId: 'master-suite', category: 'room', intendedUse: 'Room card and configurator', aspectRatio: '4:3', sourceState: 'generated', sourceNote: 'Generated locally in the Phase 11 luxury room contact sheet; first crop.' },
  { id: 'room.grand-salon.hero', entityId: 'grand-salon', category: 'room', intendedUse: 'Room card and configurator', aspectRatio: '4:3', sourceState: 'generated', sourceNote: 'Generated locally in the Phase 11 luxury room contact sheet; second crop.' },
  { id: 'room.dining.hero', entityId: 'dining-room', category: 'room', intendedUse: 'Room card and configurator', aspectRatio: '4:3', sourceState: 'generated', sourceNote: 'Generated locally in the Phase 11 luxury room contact sheet; third crop.' },
  { id: 'room.kitchen.hero', entityId: 'kitchen', category: 'room', intendedUse: 'Room card and configurator', aspectRatio: '4:3', sourceState: 'generated', sourceNote: 'Generated locally in the Phase 11 luxury room contact sheet; fourth crop.' },
  { id: 'room.pool-terrace.hero', entityId: 'pool-terrace', category: 'room', intendedUse: 'Room card and configurator', aspectRatio: '4:3', sourceState: 'generated', sourceNote: 'Generated locally in the Phase 11 luxury room contact sheet; fifth crop.' },
  { id: 'room.guest-suite.hero', entityId: 'guest-suite', category: 'room', intendedUse: 'Room card and configurator', aspectRatio: '4:3', sourceState: 'generated', sourceNote: 'Generated locally in the Phase 11 luxury room contact sheet; sixth crop.' },
  { id: 'room.garage.hero', entityId: 'garage', category: 'room', intendedUse: 'Room card and configurator', aspectRatio: '4:3', sourceState: 'generated', sourceNote: 'Generated locally in the Phase 11 luxury room contact sheet; seventh crop.' },
  { id: 'room.office.hero', entityId: 'office', category: 'room', intendedUse: 'Room card and configurator', aspectRatio: '4:3', sourceState: 'generated', sourceNote: 'Generated locally in the Phase 11 luxury room contact sheet; eighth crop.' },
  { id: 'avatar.admin.primary', entityId: 'admin-primary', category: 'avatar', intendedUse: 'Top bar administrator identity', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Generated locally in the Phase 6 sculptural KPI and administrator contact sheet; fifth crop.' },
  { id: 'avatar.owner.youssef', entityId: 'user-youssef-benkirane', category: 'avatar', intendedUse: 'Youssef Benkirane owner identity', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Approved Casahost owner portrait crop registered for stable cross-screen identity.' },
  { id: 'avatar.owner.karim', entityId: 'user-karim-bennani', category: 'avatar', intendedUse: 'Karim Bennani owner identity', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Approved Casahost owner portrait crop registered for stable cross-screen identity.' },
  { id: 'device.smart-hub.primary', entityId: 'smart-hub-primary', category: 'device', intendedUse: 'Inventory device render', aspectRatio: '1:1', sourceState: 'screenshot-embedded', sourceNote: 'Device inventory reference.' },
  { id: 'device.inventory.ch-dl100', entityId: 'model-1', category: 'device', intendedUse: 'Smart Door Lock inventory identity', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Phase 12 generated studio product contact sheet crop 6 (door-lock hardware).' },
  { id: 'device.inventory.ch-th200', entityId: 'model-2', category: 'device', intendedUse: 'Smart Thermostat inventory identity', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Phase 12 generated studio product contact sheet crop 2.' },
  { id: 'device.inventory.ch-ac300', entityId: 'model-3', category: 'device', intendedUse: 'AC Controller inventory identity', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Phase 12 generated studio product contact sheet crop 3.' },
  { id: 'device.inventory.ch-lc100', entityId: 'model-4', category: 'device', intendedUse: 'Ceiling Light Controller inventory identity', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Phase 12 generated studio product contact sheet crop 4.' },
  { id: 'device.inventory.ch-ls200', entityId: 'model-5', category: 'device', intendedUse: 'Accent LED Controller inventory identity', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Phase 12 generated studio product contact sheet crop 5.' },
  { id: 'device.inventory.ch-md100', entityId: 'model-6', category: 'device', intendedUse: 'Motion Detector inventory identity', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Phase 12 generated studio product contact sheet crop 7.' },
  { id: 'device.inventory.ch-ps120', entityId: 'model-7', category: 'device', intendedUse: 'Presence Sensor inventory identity', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Phase 12 generated studio product contact sheet crop 8.' },
  { id: 'device.inventory.ch-ws100', entityId: 'model-8', category: 'device', intendedUse: 'Window Contact Sensor inventory identity', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Phase 12 generated studio product contact sheet crop 9.' },
  { id: 'device.inventory.ch-wl100', entityId: 'model-9', category: 'device', intendedUse: 'Water Leak Sensor inventory identity', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Phase 12 generated studio product contact sheet crop 10.' },
  { id: 'device.inventory.ch-sd100', entityId: 'model-10', category: 'device', intendedUse: 'Smoke Detector inventory identity', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Phase 12 generated studio product contact sheet crop 11.' },
  { id: 'device.inventory.ch-aq200', entityId: 'model-11', category: 'device', intendedUse: 'Air Quality Monitor inventory identity', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Phase 12 generated studio product contact sheet crop 12.' },
  { id: 'device.inventory.ch-cu100', entityId: 'model-12', category: 'device', intendedUse: 'Smart Curtain Module inventory identity', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Phase 12 generated studio product contact sheet crop 13.' },
  { id: 'device.inventory.ch-gw100', entityId: 'model-13', category: 'device', intendedUse: 'Gateway Hub inventory identity', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Phase 12 generated studio product contact sheet crop 1 (gateway hardware).' },
  { id: 'gateway.casahost.primary', entityId: 'casahost-gateway', category: 'gateway', intendedUse: 'Activation and room connection panels', aspectRatio: '4:3', sourceState: 'screenshot-embedded', sourceNote: 'Activation and room references.' },
  { id: 'kpi.managed-villas', category: 'kpi', intendedUse: 'Managed properties metric illustration', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Generated locally in the Phase 6 sculptural KPI and administrator contact sheet; first crop.' },
  { id: 'kpi.vip-owners', category: 'kpi', intendedUse: 'VIP owner crown metric illustration', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Generated locally in the Phase 6 sculptural KPI and administrator contact sheet; second crop.' },
  { id: 'kpi.connected-smart-homes', category: 'kpi', intendedUse: 'Connected smart-home hub metric illustration', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Generated locally in the Phase 6 sculptural KPI and administrator contact sheet; third crop.' },
  { id: 'kpi.active-alerts', category: 'kpi', intendedUse: 'Active alert shield metric illustration', aspectRatio: '1:1', sourceState: 'generated', sourceNote: 'Generated locally in the Phase 6 sculptural KPI and administrator contact sheet; fourth crop.' },
  { id: 'map.regional-distribution', category: 'map', intendedUse: 'Property distribution map', aspectRatio: '4:3', sourceState: 'screenshot-embedded', sourceNote: 'Housing and dashboard references.' },
  { id: 'plan.tier-graphics', category: 'plan', intendedUse: 'Onboarding tier cards', aspectRatio: '3:2', sourceState: 'screenshot-embedded', sourceNote: 'Onboarding plan reference.' },
] as const satisfies readonly AssetRecord[];

export const missingAssets = assetRegistry.filter(({ sourceState }) => sourceState === 'screenshot-embedded');
