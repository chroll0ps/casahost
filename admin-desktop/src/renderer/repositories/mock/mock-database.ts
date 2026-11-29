import type {
  ActivationCode,
  AdminUser,
  Alert,
  AuditEvent,
  ContractId,
  DeviceCatalogItem,
  DeviceCatalogItemId,
  DeviceInstance,
  DeviceInstanceId,
  DeviceInventoryItem,
  DeviceInventoryItemId,
  DeviceModel,
  DeviceModelId,
  House,
  HouseId,
  IsoDateTime,
  ManagementPlan,
  ManagementPlanId,
  PlanModule,
  PlanModuleId,
  PropertyDeviceAssignment,
  PropertyDeviceAssignmentId,
  Room,
  RoomDeviceAssignment,
  RoomDeviceAssignmentId,
  RoomId,
  TrustedDevice,
  User,
  UserId,
  WebSession,
} from '../../types/domain';

const iso = (value: string) => value as IsoDateTime;
const now = iso('2026-08-12T12:00:00.000Z');
const timestamps = { createdAt: now, updatedAt: now } as const;

export type MockDatabase = {
  adminUser: AdminUser;
  activeAdminSession: boolean;
  houses: House[];
  rooms: Room[];
  users: User[];
  plans: ManagementPlan[];
  modules: PlanModule[];
  models: DeviceModel[];
  catalogItems: DeviceCatalogItem[];
  inventoryItems: DeviceInventoryItem[];
  deviceInstances: DeviceInstance[];
  propertyAssignments: PropertyDeviceAssignment[];
  roomAssignments: RoomDeviceAssignment[];
  activationCodes: ActivationCode[];
  trustedDevices: TrustedDevice[];
  sessions: WebSession[];
  auditEvents: AuditEvent[];
  alerts: Alert[];
};

export function createMockDatabase(): MockDatabase {
  const oceanicId = 'house-villa-oceanic' as HouseId;
  const noorId = 'house-villa-noor' as HouseId;
  const masterSuiteId = 'room-oceanic-master-suite' as RoomId;
  const userId = 'user-youssef-benkirane' as UserId;
  const acModelId = 'model-ac-controller' as DeviceModelId;
  const sensorModelId = 'model-temperature-sensor' as DeviceModelId;
  const acInstanceId = 'device-ac-ms-001' as DeviceInstanceId;
  const sensorInstanceId = 'device-temp-ms-001' as DeviceInstanceId;

  return {
    adminUser: {
      ...timestamps,
      id: 'admin-operations' as AdminUser['id'],
      displayName: 'CASAHOST Administrator',
      email: 'admin@casahost.local',
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
    },
    activeAdminSession: false,
    houses: [
      {
        ...timestamps,
        id: oceanicId,
        code: 'VH-0021',
        name: 'Villa Oceanic',
        status: 'LIVE',
        address: { line1: 'Ocean View', city: 'Casablanca', countryCode: 'MA' },
        heroAssetId: 'property.villa-oceanic.hero',
        activeContractId: 'contract-oceanic' as ContractId,
      },
      {
        ...timestamps,
        id: noorId,
        code: 'VH-0018',
        name: 'Villa Noor',
        status: 'LIVE',
        address: { line1: 'Palmeraie', city: 'Marrakech', countryCode: 'MA' },
        heroAssetId: 'property.villa-noor.hero',
      },
    ],
    rooms: [
      {
        ...timestamps,
        id: masterSuiteId,
        houseId: oceanicId,
        name: 'Master Suite',
        type: 'MASTER_SUITE',
        status: 'ACTIVE',
        floor: 'Floor 2',
        areaSquareMeters: 42,
        imageAssetId: 'room.master-suite.hero',
      },
      {
        ...timestamps,
        id: 'room-oceanic-entrance' as RoomId,
        houseId: oceanicId,
        name: 'Entrance',
        type: 'ENTRANCE',
        status: 'ACTIVE',
        floor: 'Ground floor',
      },
      {
        ...timestamps,
        id: 'room-noor-master-suite' as RoomId,
        houseId: noorId,
        name: 'Master Suite',
        type: 'MASTER_SUITE',
        status: 'ACTIVE',
        floor: 'Floor 1',
      },
    ],
    users: [
      {
        ...timestamps,
        id: userId,
        displayName: 'Youssef Benkirane',
        email: 'y.benkirane@example.com',
        phone: '+212 6 12 34 56 78',
        status: 'ACTIVE',
      },
      {
        ...timestamps,
        id: 'user-fatima-zahra' as UserId,
        displayName: 'Fatima Zahra',
        email: 'fatima.zahra@example.com',
        status: 'ACTIVE',
      },
    ],
    modules: [
      {
        id: 'module-energy' as PlanModuleId,
        code: 'ENERGY_MONITORING',
        name: 'Energy Monitoring',
        description: 'Track real-time energy consumption and trends.',
        monthlyPrice: 49,
        eligibleTiers: ['SILVER', 'GOLD', 'PLATINUM', 'SIGNATURE'],
        includedInTiers: ['PLATINUM', 'SIGNATURE'],
        enabledDeviceCategories: ['SENSORS'],
        requiredDeviceCategories: ['SENSORS'],
        recommendedDeviceCategories: ['SENSORS'],
        recommendedForRoomTypes: ['KITCHEN', 'POOL_TERRACE'],
        prerequisites: ['Approved energy meter or circuit monitor'],
      },
      {
        id: 'module-hvac' as PlanModuleId,
        code: 'HVAC_SUPERVISION',
        name: 'HVAC Supervision',
        description: 'Monitor and optimize climate systems.',
        monthlyPrice: 49,
        eligibleTiers: ['GOLD', 'PLATINUM', 'SIGNATURE'],
        includedInTiers: ['PLATINUM', 'SIGNATURE'],
        enabledDeviceCategories: ['CLIMATE'],
        requiredDeviceCategories: ['CLIMATE'],
        recommendedDeviceCategories: ['CLIMATE', 'SENSORS'],
        recommendedForRoomTypes: ['MASTER_SUITE', 'BEDROOM', 'GRAND_SALON'],
        prerequisites: ['Compatible HVAC controller'],
      },
      {
        id: 'module-security' as PlanModuleId,
        code: 'SMART_SECURITY', name: 'Smart Security', description: 'Advanced perimeter and access security suite.', monthlyPrice: 79,
        eligibleTiers: ['GOLD', 'PLATINUM', 'SIGNATURE'], includedInTiers: ['SIGNATURE'],
        enabledDeviceCategories: ['SECURITY', 'SAFETY'], requiredDeviceCategories: ['SECURITY'], recommendedDeviceCategories: ['SECURITY', 'SAFETY'],
        recommendedForRoomTypes: ['ENTRANCE', 'GARAGE', 'GARDEN'], prerequisites: ['Approved smart lock or security hub'],
      },
      {
        id: 'module-vip' as PlanModuleId,
        code: 'VIP_GUEST_ACCESS', name: 'VIP Guest Access', description: 'Manage premium guest access experiences.', monthlyPrice: 39,
        eligibleTiers: ['PLATINUM', 'SIGNATURE'], includedInTiers: ['SIGNATURE'],
        enabledDeviceCategories: ['SECURITY', 'COMFORT'], requiredDeviceCategories: ['SECURITY'], recommendedDeviceCategories: ['SECURITY', 'COMFORT'],
        recommendedForRoomTypes: ['GUEST_SUITE', 'ENTRANCE'], prerequisites: ['Smart access controller'],
      },
      {
        id: 'module-water' as PlanModuleId,
        code: 'WATER_LEAK_DETECTION', name: 'Water Leak Detection', description: 'Detect leaks with real-time safety alerts.', monthlyPrice: 39,
        eligibleTiers: ['SILVER', 'GOLD', 'PLATINUM', 'SIGNATURE'], includedInTiers: ['SIGNATURE'],
        enabledDeviceCategories: ['SAFETY', 'SENSORS'], requiredDeviceCategories: ['SENSORS'], recommendedDeviceCategories: ['SAFETY', 'SENSORS'],
        recommendedForRoomTypes: ['BATHROOM', 'KITCHEN', 'POOL_TERRACE'], prerequisites: ['Water leak sensor'],
      },
      {
        id: 'module-pms' as PlanModuleId,
        code: 'PMS_SYNC', name: 'PMS Sync', description: 'Synchronize with supported property systems.', monthlyPrice: 59,
        eligibleTiers: ['PLATINUM', 'SIGNATURE'], includedInTiers: ['SIGNATURE'],
        enabledDeviceCategories: ['GATEWAY'], requiredDeviceCategories: ['GATEWAY'], recommendedDeviceCategories: ['GATEWAY'],
        recommendedForRoomTypes: ['GUEST_SUITE'], prerequisites: ['Supported PMS account and gateway'],
      },
      {
        id: 'module-maintenance' as PlanModuleId,
        code: 'PREVENTIVE_MAINTENANCE', name: 'Preventive Maintenance', description: 'Automate maintenance planning and alerts.', monthlyPrice: 49,
        eligibleTiers: ['GOLD', 'PLATINUM', 'SIGNATURE'], includedInTiers: ['SIGNATURE'],
        enabledDeviceCategories: ['SENSORS', 'CLIMATE', 'SAFETY'], requiredDeviceCategories: ['SENSORS'], recommendedDeviceCategories: ['SENSORS'],
        recommendedForRoomTypes: ['GARAGE', 'POOL_TERRACE'], prerequisites: ['Telemetry-capable equipment'],
      },
    ],
    plans: [
      {
        id: 'plan-silver' as ManagementPlanId, tier: 'SILVER', name: 'Silver', positioningLine: 'Essential management', monthlyBasePrice: 199,
        maximumDeviceInstances: 20, includedModuleIds: [], analyticsLevel: 'Basic Analytics · Monthly Reports', securityLevel: 'Standard Security · Role-based Access',
        supportLevel: 'Standard Support · Email & Chat', maintenanceLevel: 'Standard Maintenance · Business Hours', ownerControlCapabilities: ['Core device status', 'Basic owner controls'],
        deploymentNotes: { setupTime: '5–7 business days', contractTerm: '12 months', payment: 'Monthly in advance', cancellation: '30 days notice' },
      },
      {
        id: 'plan-gold' as ManagementPlanId,
        tier: 'GOLD',
        name: 'Gold',
        positioningLine: 'Advanced management',
        monthlyBasePrice: 499,
        maximumDeviceInstances: 75,
        includedModuleIds: [],
        analyticsLevel: 'Advanced Analytics · Weekly Reports', securityLevel: 'Enhanced Security · MFA & Audit Logs',
        supportLevel: 'Priority Support · Email, Chat & Phone', maintenanceLevel: 'Advanced Maintenance · 24/7 Remote Monitoring', ownerControlCapabilities: ['Full owner controls', 'Guest access scheduling'],
        discountRule: { moduleCountThreshold: 4, percentage: 10 },
        deploymentNotes: { setupTime: '3–5 business days', contractTerm: '12 months', payment: 'Monthly in advance', cancellation: '30 days notice' },
      },
      {
        id: 'plan-platinum' as ManagementPlanId, tier: 'PLATINUM', name: 'Platinum', positioningLine: 'Enterprise management', monthlyBasePrice: 999,
        maximumDeviceInstances: 200, includedModuleIds: ['module-energy', 'module-hvac'] as PlanModuleId[], analyticsLevel: 'Predictive Analytics · Real-time Insights',
        securityLevel: 'Enterprise Security · SSO, MFA & Compliance', supportLevel: 'Premium Support · 24/7 Phone & Dedicated', maintenanceLevel: 'Proactive Maintenance · On-site & Remote',
        ownerControlCapabilities: ['Advanced owner automation', 'Multiple access profiles'], discountRule: { moduleCountThreshold: 3, percentage: 10 },
        deploymentNotes: { setupTime: '2–4 business days', contractTerm: '12 months', payment: 'Monthly in advance', cancellation: '30 days notice' },
      },
      {
        id: 'plan-signature' as ManagementPlanId, tier: 'SIGNATURE', name: 'Signature', positioningLine: 'Bespoke enterprise', monthlyBasePrice: null,
        includedModuleIds: ['module-energy', 'module-hvac', 'module-security', 'module-vip', 'module-water', 'module-pms', 'module-maintenance'] as PlanModuleId[],
        analyticsLevel: 'Custom Analytics · AI & Custom Dashboards', securityLevel: 'Advanced Security · Custom Policies & Compliance',
        supportLevel: 'Dedicated Support · 24/7 Dedicated Manager', maintenanceLevel: 'Tailored Maintenance · Dedicated On-site Team', ownerControlCapabilities: ['Bespoke controls', 'Unlimited access profiles'],
        deploymentNotes: { setupTime: 'Custom deployment plan', contractTerm: 'Tailored agreement', payment: 'Contact Sales', cancellation: 'Per agreement' },
      },
    ],
    models: [
      {
        id: acModelId,
        manufacturer: 'CASAHOST',
        modelCode: 'CH-AC300',
        displayName: 'AC Controller',
        category: 'CLIMATE',
        connectivity: ['WIFI'],
        capabilityIds: [],
      },
      {
        id: sensorModelId,
        manufacturer: 'CASAHOST',
        modelCode: 'CH-TS100',
        displayName: 'Temperature Sensor',
        category: 'SENSORS',
        connectivity: ['ZIGBEE'],
        capabilityIds: [],
      },
    ],
    catalogItems: [
      { ...timestamps, id: 'catalog-ac' as DeviceCatalogItemId, deviceModelId: acModelId, supported: true, approvedForDeployment: true },
      { ...timestamps, id: 'catalog-temp' as DeviceCatalogItemId, deviceModelId: sensorModelId, supported: true, approvedForDeployment: true },
    ],
    inventoryItems: [
      { ...timestamps, id: 'inventory-ac-001' as DeviceInventoryItemId, deviceModelId: acModelId, serialNumber: 'AC-0001', condition: 'NEW', status: 'ALLOCATED' },
      { ...timestamps, id: 'inventory-temp-001' as DeviceInventoryItemId, deviceModelId: sensorModelId, serialNumber: 'TS-0001', condition: 'NEW', status: 'ALLOCATED' },
      { ...timestamps, id: 'inventory-ac-002' as DeviceInventoryItemId, deviceModelId: acModelId, serialNumber: 'AC-0002', condition: 'NEW', status: 'AVAILABLE' },
    ],
    deviceInstances: [
      { ...timestamps, id: acInstanceId, inventoryItemId: 'inventory-ac-001' as DeviceInventoryItemId, deviceModelId: acModelId, status: 'ONLINE', displayName: 'Master Suite AC', installedAt: now, lastSeenAt: now },
      { ...timestamps, id: sensorInstanceId, inventoryItemId: 'inventory-temp-001' as DeviceInventoryItemId, deviceModelId: sensorModelId, status: 'ONLINE', displayName: 'Master Suite Temperature', installedAt: now, lastSeenAt: now },
    ],
    propertyAssignments: [
      { ...timestamps, id: 'property-device-ac' as PropertyDeviceAssignmentId, deviceInstanceId: acInstanceId, houseId: oceanicId, assignedAt: now },
      { ...timestamps, id: 'property-device-temp' as PropertyDeviceAssignmentId, deviceInstanceId: sensorInstanceId, houseId: oceanicId, assignedAt: now },
    ],
    roomAssignments: [
      { ...timestamps, id: 'room-device-ac' as RoomDeviceAssignmentId, deviceInstanceId: acInstanceId, houseId: oceanicId, roomId: masterSuiteId, assignedAt: now },
      { ...timestamps, id: 'room-device-temp' as RoomDeviceAssignmentId, deviceInstanceId: sensorInstanceId, houseId: oceanicId, roomId: masterSuiteId, assignedAt: now },
    ],
    activationCodes: [],
    trustedDevices: [],
    sessions: [],
    auditEvents: [],
    alerts: [
      { ...timestamps, id: 'alert-energy' as Alert['id'], houseId: oceanicId, severity: 'WARNING', status: 'OPEN', code: 'ENERGY_THRESHOLD', title: 'Energy threshold exceeded', message: 'Energy usage is above the configured threshold.' },
    ],
  };
}
