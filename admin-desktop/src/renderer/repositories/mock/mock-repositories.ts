import type {
  ActivationCode,
  ActivationCodeId,
  AuditEvent,
  DeviceCatalogItemId,
  DeviceInstanceId,
  DeviceInventoryItemId,
  House,
  HouseId,
  IsoDateTime,
  Room,
  RoomDeviceAssignment,
  RoomDeviceAssignmentId,
  RoomId,
  TrustedDeviceId,
  User,
  UserId,
  WebSessionId,
} from '../../types/domain';
import type { RepositoryBundle } from '../repository-bundle';
import {
  RepositoryError,
  paginate,
  type AuditRepository,
  type AuthRepository,
  type CreateInventoryItemInput,
  type CreateRoomInput,
  type CreateUserInput,
  type CredentialRepository,
  type DashboardRepository,
  type DeviceCatalogRepository,
  type DeviceInstanceRepository,
  type DeviceInventoryRepository,
  type DevicePermissionRepository,
  type HouseRepository,
  type HousingsPortfolioRepository,
  type OnboardingRepository,
  type PlanRepository,
  type PropertyDetailsRepository,
  type RoomRepository,
  type UpdateRoomInput,
  type UpdateUserInput,
  type UserRepository,
} from '../interfaces';
import type { MockDatabase } from './mock-database';
import type { MockScenarioController } from './mock-scenario';
import { mockDashboardSnapshot } from './mock-dashboard-fixture';
import { mockHousingsPortfolioSnapshot } from './mock-housings-portfolio-fixture';
import { findMockPropertyDetailsSnapshot } from './mock-property-details-fixture';
import { createMockRoomConfiguratorStore } from './mock-room-configurator-fixture';
import { createMockDeviceInventoryDashboardStore } from './mock-device-inventory-dashboard-fixture';
import { createMockOwnerDeviceAccessStore } from './mock-owner-device-access-fixture';
import { createMockUserDirectoryStore } from './mock-user-directory-fixture';
import { createMockUserDetailsStore } from './mock-user-details-fixture';

const now = () => new Date().toISOString() as IsoDateTime;
const normalize = (value: string) => value.trim().toLocaleLowerCase();
const createId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;

const findOrThrow = <TItem>(
  items: readonly TItem[],
  predicate: (item: TItem) => boolean,
  entityName: string,
): TItem => {
  const item = items.find(predicate);
  if (!item) throw new RepositoryError('NOT_FOUND', `${entityName} was not found.`);
  return item;
};

export function createMockRepositories(
  database: MockDatabase,
  scenario: MockScenarioController,
): RepositoryBundle {
  const roomConfiguratorStore = createMockRoomConfiguratorStore();
  const deviceInventoryDashboardStore = createMockDeviceInventoryDashboardStore();
  const ownerDeviceAccess = createMockOwnerDeviceAccessStore();
  const userDirectoryStore = createMockUserDirectoryStore();
  const auth: AuthRepository = {
    login: (credentials) => scenario.execute(() => {
      if (normalize(credentials.identifier) !== database.adminUser.email || credentials.password !== 'password') {
        throw new RepositoryError('UNAUTHORIZED', 'Invalid administrator credentials.');
      }
      database.activeAdminSession = true;
      return {
        adminUser: database.adminUser,
        accessToken: 'mock-access-token',
        refreshCredential: 'mock-opaque-refresh-credential',
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      };
    }),
    getCurrentAdmin: () => scenario.execute(() => database.activeAdminSession ? database.adminUser : null),
    logout: () => scenario.execute(() => { database.activeAdminSession = false; }),
  };

  const houses: HouseRepository = {
    list: (request) => scenario.execute(() => {
      const search = normalize(request.search ?? '');
      const filtered = database.houses.filter((house) =>
        (!search || normalize(`${house.name} ${house.code} ${house.address.city}`).includes(search)) &&
        (!request.status || house.status === request.status) &&
        (!request.city || normalize(house.address.city) === normalize(request.city)));
      return paginate(filtered, request);
    }),
    getById: (houseId) => scenario.execute(() => findOrThrow(database.houses, (house) => house.id === houseId, 'House')),
    create: (input) => scenario.execute(() => {
      if (database.houses.some((house) => normalize(house.code) === normalize(input.code))) throw new RepositoryError('CONFLICT', 'House code already exists.');
      const timestamp = now();
      const house: House = { ...input, id: createId('house') as HouseId, status: 'DRAFT', createdAt: timestamp, updatedAt: timestamp };
      database.houses.push(house);
      return house;
    }),
    update: (houseId, input) => scenario.execute(() => {
      const index = database.houses.findIndex((house) => house.id === houseId);
      if (index < 0) throw new RepositoryError('NOT_FOUND', 'House was not found.');
      const existing = database.houses[index];
      if (!existing) throw new RepositoryError('NOT_FOUND', 'House was not found.');
      const updated = { ...existing, ...input, updatedAt: now() } satisfies House;
      database.houses[index] = updated;
      return updated;
    }),
  };

  const rooms: RoomRepository = {
    list: (request) => scenario.execute(() => {
      const search = normalize(request.search ?? '');
      return paginate(database.rooms.filter((room) => room.houseId === request.houseId && (!search || normalize(room.name).includes(search)) && (!request.type || room.type === request.type)), request);
    }),
    getById: (roomId) => scenario.execute(() => findOrThrow(database.rooms, (room) => room.id === roomId, 'Room')),
    create: (input: CreateRoomInput) => scenario.execute(() => {
      findOrThrow(database.houses, (house) => house.id === input.houseId, 'House');
      const timestamp = now();
      const room: Room = { ...input, id: createId('room') as RoomId, createdAt: timestamp, updatedAt: timestamp };
      database.rooms.push(room);
      return room;
    }),
    update: (roomId, input: UpdateRoomInput) => scenario.execute(() => {
      const index = database.rooms.findIndex((room) => room.id === roomId);
      const existing = database.rooms[index];
      if (!existing) throw new RepositoryError('NOT_FOUND', 'Room was not found.');
      const updated = { ...existing, ...input, updatedAt: now() } satisfies Room;
      database.rooms[index] = updated;
      return updated;
    }),
    delete: (roomId, houseId) => scenario.execute(() => {
      const index = database.rooms.findIndex((room) => room.id === roomId && room.houseId === houseId);
      if (index < 0) throw new RepositoryError('NOT_FOUND', 'Room was not found.');
      database.rooms.splice(index, 1);
    }),
  };

  const plans: PlanRepository = {
    listPlans: () => scenario.execute(() => database.plans),
    getPlan: (planId) => scenario.execute(() => findOrThrow(database.plans, (plan) => plan.id === planId, 'Management plan')),
    listModules: () => scenario.execute(() => database.modules),
    getOnboardingCatalog: (onboardingId) => scenario.execute(() => {
      const valid = onboardingId === 'draft-property-setup' || database.houses.some((house) => house.id === onboardingId);
      if (!valid) throw new RepositoryError('NOT_FOUND', 'The onboarding draft or property was not found.');
      return { onboardingId, plans: structuredClone(database.plans), modules: structuredClone(database.modules) };
    }),
  };

  const deviceCatalog: DeviceCatalogRepository = {
    list: (request) => scenario.execute(() => {
      const search = normalize(request.search ?? '');
      const records = database.catalogItems.flatMap((catalogItem) => {
        const model = database.models.find((candidate) => candidate.id === catalogItem.deviceModelId);
        if (!model || (request.supported !== undefined && catalogItem.supported !== request.supported) || (search && !normalize(`${model.displayName} ${model.modelCode}`).includes(search))) return [];
        return [{ catalogItem, model }];
      });
      return paginate(records, request);
    }),
    getById: (catalogItemId: DeviceCatalogItemId) => scenario.execute(() => {
      const catalogItem = findOrThrow(database.catalogItems, (item) => item.id === catalogItemId, 'Device catalog item');
      const model = findOrThrow(database.models, (item) => item.id === catalogItem.deviceModelId, 'Device model');
      return { catalogItem, model };
    }),
    getModel: (modelId) => scenario.execute(() => findOrThrow(database.models, (model) => model.id === modelId, 'Device model')),
  };

  const deviceInventory: DeviceInventoryRepository = {
    list: (request) => scenario.execute(() => {
      const search = normalize(request.search ?? '');
      return paginate(database.inventoryItems.filter((item) => (!request.status || item.status === request.status) && (!request.deviceModelId || item.deviceModelId === request.deviceModelId) && (!search || normalize(item.serialNumber).includes(search))), request);
    }),
    getById: (inventoryItemId: DeviceInventoryItemId) => scenario.execute(() => findOrThrow(database.inventoryItems, (item) => item.id === inventoryItemId, 'Inventory item')),
    create: (input: CreateInventoryItemInput) => scenario.execute(() => {
      if (database.inventoryItems.some((item) => normalize(item.serialNumber) === normalize(input.serialNumber))) throw new RepositoryError('CONFLICT', 'Serial number already exists.');
      findOrThrow(database.models, (model) => model.id === input.deviceModelId, 'Device model');
      const timestamp = now();
      const item = { ...input, id: createId('inventory') as DeviceInventoryItemId, createdAt: timestamp, updatedAt: timestamp };
      database.inventoryItems.push(item);
      return item;
    }),
  };

  const deviceInstances: DeviceInstanceRepository = {
    listInstalledByHouse: (houseId: HouseId) => scenario.execute(() => database.propertyAssignments.filter((assignment) => assignment.houseId === houseId && !assignment.unassignedAt).map((propertyAssignment) => { const instance = findOrThrow(database.deviceInstances, (candidate) => candidate.id === propertyAssignment.deviceInstanceId, 'Device instance'); const roomAssignment = database.roomAssignments.find((assignment) => assignment.deviceInstanceId === propertyAssignment.deviceInstanceId && !assignment.unassignedAt); return roomAssignment ? { instance, propertyAssignment, roomAssignment } : { instance, propertyAssignment }; })),
    getById: (deviceInstanceId: DeviceInstanceId) => scenario.execute(() => {
      const instance = findOrThrow(database.deviceInstances, (item) => item.id === deviceInstanceId, 'Device instance');
      const propertyAssignment = findOrThrow(database.propertyAssignments, (item) => item.deviceInstanceId === deviceInstanceId && !item.unassignedAt, 'Property device assignment');
      const roomAssignment = database.roomAssignments.find((item) => item.deviceInstanceId === deviceInstanceId && !item.unassignedAt);
      return roomAssignment ? { instance, propertyAssignment, roomAssignment } : { instance, propertyAssignment };
    }),
    assignToRoom: (deviceInstanceId: DeviceInstanceId, roomId: RoomId) => scenario.execute(() => {
      const propertyAssignment = findOrThrow(database.propertyAssignments, (item) => item.deviceInstanceId === deviceInstanceId && !item.unassignedAt, 'Property device assignment');
      const room = findOrThrow(database.rooms, (item) => item.id === roomId, 'Room');
      if (room.houseId !== propertyAssignment.houseId) throw new RepositoryError('VALIDATION', 'Device and room must belong to the same property.');
      const timestamp = now();
      for (const assignment of database.roomAssignments) if (assignment.deviceInstanceId === deviceInstanceId && !assignment.unassignedAt) Object.assign(assignment, { unassignedAt: timestamp, updatedAt: timestamp });
      const assignment: RoomDeviceAssignment = { id: createId('room-device') as RoomDeviceAssignmentId, deviceInstanceId, houseId: room.houseId, roomId, assignedAt: timestamp, createdAt: timestamp, updatedAt: timestamp };
      database.roomAssignments.push(assignment);
      return assignment;
    }),
  };

  const users: UserRepository = {
    list: (request) => scenario.execute(() => { const search = normalize(request.search ?? ''); return paginate(database.users.filter((user) => (!request.status || user.status === request.status) && (!search || normalize(`${user.displayName} ${user.email}`).includes(search))), request); }),
    getById: (userId: UserId) => scenario.execute(() => findOrThrow(database.users, (user) => user.id === userId, 'User')),
    create: (input: CreateUserInput) => scenario.execute(() => { if (database.users.some((user) => normalize(user.email) === normalize(input.email))) throw new RepositoryError('CONFLICT', 'Email already exists.'); const timestamp = now(); const user: User = { ...input, id: createId('user') as UserId, status: 'PENDING', createdAt: timestamp, updatedAt: timestamp }; database.users.push(user); return user; }),
    update: (userId: UserId, input: UpdateUserInput) => scenario.execute(() => { const index = database.users.findIndex((user) => user.id === userId); const existing = database.users[index]; if (!existing) throw new RepositoryError('NOT_FOUND', 'User was not found.'); const updated = { ...existing, ...input, updatedAt: now() } satisfies User; database.users[index] = updated; return updated; }),
  };

  const devicePermissions: DevicePermissionRepository = {
    getPolicy: (userId, houseId) => scenario.execute(async () => {
      const workspace = await ownerDeviceAccess.getWorkspace(userId, houseId);
      const timestamp = new Date().toISOString();
      return { userId, houseId, devicePermissions: workspace.rules.filter((rule) => rule.scope.kind !== 'CAPABILITY').map((rule) => ({ id: rule.id, userId, scope: rule.scope, decision: rule.decision, changedByAdminUserId: 'admin-operations', createdAt: timestamp, updatedAt: timestamp })), capabilityPermissions: workspace.rules.filter((rule) => rule.scope.kind === 'CAPABILITY').map((rule) => ({ id: rule.id, userId, scope: rule.scope, decision: rule.decision, changedByAdminUserId: 'admin-operations', createdAt: timestamp, updatedAt: timestamp })) } as unknown as import('../interfaces').UserDevicePolicy;
    }),
    replacePolicy: (userId, houseId, policy) => scenario.execute(async () => {
      const workspace = await ownerDeviceAccess.getWorkspace(userId, houseId);
      await ownerDeviceAccess.savePolicy(userId, houseId, { expectedRevision: workspace.revision, rules: [...policy.devicePermissions, ...policy.capabilityPermissions].map((item) => ({ id: item.id, scope: item.scope, decision: item.decision })), actorName: 'CASAHOST Administrator', reason: 'Legacy policy adapter update' });
      return { userId, houseId, ...policy };
    }),
  };

  const credentials: CredentialRepository = {
    createActivationCode: (userId) => scenario.execute(() => { findOrThrow(database.users, (user) => user.id === userId, 'User'); database.activationCodes = database.activationCodes.filter((code) => code.userId !== userId || code.status !== 'ACTIVE'); const timestamp = now(); const code: ActivationCode = { id: createId('activation') as ActivationCodeId, userId, status: 'ACTIVE', remainingAttempts: 5, expiresAt: new Date(Date.now() + 900_000).toISOString() as IsoDateTime, createdAt: timestamp, updatedAt: timestamp }; database.activationCodes.push(code); return code; }),
    revokeActivationCode: (userId) => scenario.execute(() => { const timestamp = now(); database.activationCodes = database.activationCodes.map((code) => code.userId === userId && code.status === 'ACTIVE' ? { ...code, status: 'REVOKED', revokedAt: timestamp, updatedAt: timestamp } : code); }),
    listTrustedDevices: (userId) => scenario.execute(() => database.trustedDevices.filter((item) => item.userId === userId)),
    revokeTrustedDevice: (userId, trustedDeviceId: TrustedDeviceId) => scenario.execute(() => { const timestamp = now(); database.trustedDevices = database.trustedDevices.map((item) => item.userId === userId && item.id === trustedDeviceId ? { ...item, status: 'REVOKED', revokedAt: timestamp, updatedAt: timestamp } : item); }),
    listSessions: (userId) => scenario.execute(() => database.sessions.filter((item) => item.userId === userId)),
    revokeSession: (userId, sessionId: WebSessionId) => scenario.execute(() => { database.sessions = database.sessions.map((item) => item.userId === userId && item.id === sessionId ? { ...item, status: 'REVOKED', updatedAt: now() } : item); }),
  };

  const audit: AuditRepository = { list: (request) => scenario.execute(() => paginate(database.auditEvents.filter((event: AuditEvent) => (!request.userId || (event.target.kind === 'USER' && event.target.userId === request.userId)) && (!request.houseId || (event.target.kind === 'HOUSE' && event.target.houseId === request.houseId))), request)) };
  const dashboard: DashboardRepository = {
    getSnapshot: () => scenario.execute(() => structuredClone(mockDashboardSnapshot)),
  };
  const housingsPortfolio: HousingsPortfolioRepository = {
    getSnapshot: () => scenario.execute(() => structuredClone(mockHousingsPortfolioSnapshot)),
  };

  const propertyDetails: PropertyDetailsRepository = {
    getSnapshot: (houseId) => scenario.execute(() => {
      const snapshot = findMockPropertyDetailsSnapshot(houseId);
      if (!snapshot) throw new RepositoryError('NOT_FOUND', 'Property details were not found.');
      return snapshot;
    }),
    restartGateway: (houseId) => scenario.execute(() => {
      if (!findMockPropertyDetailsSnapshot(houseId)) throw new RepositoryError('NOT_FOUND', 'Property details were not found.');
      return { accepted: true, message: 'Gateway restart safely queued through the backend service boundary.' };
    }),
    runDiagnostics: (houseId, deviceInstanceId) => scenario.execute(() => {
      if (!findMockPropertyDetailsSnapshot(houseId)) throw new RepositoryError('NOT_FOUND', 'Property details were not found.');
      return { accepted: true, message: deviceInstanceId ? `Diagnostics completed for installed instance ${deviceInstanceId}. No issues found.` : 'Property diagnostics completed. All reachable equipment is healthy.' };
    }),
  };

  const onboarding: OnboardingRepository = {
    getConfiguration: () => scenario.execute(() => ({
      owners: [
        { id: 'user-karim-bennani' as UserId, displayName: 'Karim Bennani', avatarAssetId: 'avatar.admin.primary' },
        ...database.users.filter((user) => user.status === 'ACTIVE').map((user) => ({ id: user.id, displayName: user.displayName, ...(user.avatarAssetId ? { avatarAssetId: user.avatarAssetId } : {}) })),
      ],
      cities: ['Tangier', 'Casablanca', 'Marrakech', 'Rabat', 'Agadir'],
    })),
    activateProperty: (input) => scenario.execute(() => ({ id: `house-${Date.now()}`, name: input.propertyName })),
    getActivationReadiness: (propertyId) => scenario.execute(() => ({
      propertyId: Number(propertyId),
      configurationReady: true,
      operationalReady: false,
      readinessScore: 100,
      property: { ready: true, name: 'Villa Casablanca', code: 'VH-001', ownerName: 'Owner A', location: 'Casablanca, Morocco', status: 'IN_SETUP' },
      rooms: { ready: true, count: 2, roomNames: ['Bedroom', 'Kitchen'] },
      controllers: { ready: true, count: 2, items: [{ id: 1, controllerKey: 'ctrl_a1', name: 'A1', controllerType: 'RASPBERRY_PI', availability: 'OFFLINE', configurationVersion: 1, appliedConfigurationVersion: null, ready: false }] },
      devices: { ready: true, count: 6, items: [{ id: 1, displayName: 'Light', deviceType: 'LIGHT', roomName: 'Bedroom', controllerName: 'A1', ready: true }] },
      capabilities: { ready: true, count: 6, valid: true },
      bindings: { ready: true, configuredCount: 6, totalDevices: 6 },
      connectivity: { ready: false, onlineCount: 0, totalControllers: 2 },
      owner: { ready: true, name: 'Owner A', email: 'owner@casahost.test', pinConfigured: true },
      blockers: [],
      warnings: ['2 of 2 controllers are currently OFFLINE'],
    })),
    activatePropertyDirect: (propertyId) => scenario.execute(() => ({ id: Number(propertyId), status: 'ACTIVE' })),
    getRooms: () => scenario.execute(() => []),
    createRoom: (propertyId, room) => scenario.execute(() => ({ id: Date.now(), propertyId: Number(propertyId), name: room.name, type: room.type })),
    deleteRoom: () => scenario.execute(() => {}),
    getControllerNodes: () => scenario.execute(() => []),
    getAvailableHardwareAssets: () => scenario.execute(() => []),
    createControllerNode: (propertyId, c) => scenario.execute(() => ({ id: Date.now(), controllerKey: 'ctrl_' + Date.now(), name: c.name, controllerType: c.controllerType, propertyId: Number(propertyId), roomId: c.roomId ?? null, status: 'ACTIVE' })),
    deleteControllerNode: () => scenario.execute(() => {}),
    getControllableDevices: () => scenario.execute(() => []),
    createControllableDevice: (propertyId, d) => scenario.execute(() => ({ id: Date.now(), deviceKey: 'dev_' + Date.now(), displayName: d.displayName, deviceType: d.deviceType, configurationStatus: 'ACTIVE', propertyId: Number(propertyId), roomId: d.roomId ?? null, controllerNodeId: d.controllerNodeId ?? null, capabilities: [] })),
    updateControllableDevice: (propertyId, devId, d) => scenario.execute(() => ({ id: devId, deviceKey: 'dev_' + devId, displayName: d.displayName, deviceType: d.deviceType, configurationStatus: 'ACTIVE', propertyId: Number(propertyId), roomId: d.roomId ?? null, controllerNodeId: d.controllerNodeId ?? null, capabilities: [] })),
    deleteControllableDevice: () => scenario.execute(() => {}),
    getDeviceBinding: () => scenario.execute(() => ({ bindingType: 'RELAY', bindingConfig: '{"channel":1}' })),
    saveDeviceBinding: (_id, type, config) => scenario.execute(() => ({ bindingType: type, bindingConfig: config })),
  };

  const roomConfigurator = {
    getSnapshot: (roomId: string) => scenario.execute(() => roomConfiguratorStore.getSnapshot(roomId)),
    saveConfiguration: (roomId: string, configuration: import('../interfaces').RoomConfiguration) => scenario.execute(() => roomConfiguratorStore.saveConfiguration(roomId, configuration)),
    allocateDevice: (input: import('../interfaces').AllocateRoomDeviceInput) => scenario.execute(() => roomConfiguratorStore.allocateDevice(input.roomId, input.deviceRecordId)),
    unassignDevice: (roomId: string, deviceRecordId: string) => scenario.execute(() => roomConfiguratorStore.unassignDevice(roomId, deviceRecordId)),
    toggleAutomation: (roomId: string, automationId: string, enabled: boolean) => scenario.execute(() => roomConfiguratorStore.toggleAutomation(roomId, automationId, enabled)),
  } satisfies import('../interfaces').RoomConfiguratorRepository;

  const deviceInventoryDashboard = {
    getSnapshot: (filters: import('../interfaces').DeviceInventoryDashboardFilters) => scenario.execute(() => deviceInventoryDashboardStore.getSnapshot(filters)),
    registerDevice: (input: import('../interfaces').RegisterInventoryDeviceInput) => scenario.execute(() => deviceInventoryDashboardStore.registerDevice(input)),
    reserveUnit: (input: import('../interfaces').AllocateInventoryUnitInput) => scenario.execute(() => deviceInventoryDashboardStore.reserveUnit(input)),
    releaseUnit: (unitId: string) => scenario.execute(() => deviceInventoryDashboardStore.releaseUnit(unitId)),
    markAttention: (unitId: string) => scenario.execute(() => deviceInventoryDashboardStore.markAttention(unitId)),
  } satisfies import('../interfaces').DeviceInventoryDashboardRepository;
  const hardwareInventory = {
    list: () => Promise.resolve({ content: [], page: 0, size: 8, totalElements: 0, totalPages: 0, first: true, last: true, counts: { total: 0, inStock: 0, installed: 0, maintenance: 0, retired: 0 } }),
    get: () => Promise.reject(new RepositoryError('NOT_FOUND', 'Hardware asset is not available in mock mode.')),
    create: () => Promise.reject(new RepositoryError('NOT_CONFIGURED', 'Use the real API for physical hardware inventory.')),
    update: () => Promise.reject(new RepositoryError('NOT_CONFIGURED', 'Use the real API for physical hardware inventory.')),
    transition: () => Promise.reject(new RepositoryError('NOT_CONFIGURED', 'Use the real API for physical hardware inventory.')),
    delete: () => Promise.reject(new RepositoryError('NOT_CONFIGURED', 'Use the real API for physical hardware inventory.')),
    available: () => Promise.resolve([]),
  } satisfies import('../interfaces').HardwareInventoryRepository;

  const userDirectory = {
    getSnapshot: (filters?: import('../interfaces').UserDirectoryFilters) => scenario.execute(() => userDirectoryStore.getSnapshot(filters)),
    listClientAccounts: () => Promise.resolve([] as const),
    createUser: (input: import('../interfaces').CreateDirectoryUserInput) => scenario.execute(() => userDirectoryStore.createUser(input)),
    updateUserStatus: (userId: string, status: import('../interfaces').UserDirectoryAccountStatus) => scenario.execute(() => userDirectoryStore.updateUserStatus(userId, status)),
    deleteUser: (userId: string) => scenario.execute(() => userDirectoryStore.deleteUser(userId)),
  } satisfies import('../interfaces').UserDirectoryRepository;

  const userDetailsStore = createMockUserDetailsStore();

  const userDetails = {
    getSnapshot: (userId: UserId) => scenario.execute(() => userDetailsStore.getSnapshot(userId)),
    regenerateActivationPin: (userId: UserId) => scenario.execute(() => userDetailsStore.regenerateActivationPin(userId)),
    invalidateActivationPin: (userId: UserId) => scenario.execute(() => userDetailsStore.invalidateActivationPin(userId)),
    refreshWebLoginQr: (userId: UserId) => scenario.execute(() => userDetailsStore.refreshWebLoginQr(userId)),
    revokeTrustedDevice: (userId: UserId, deviceId: string) => scenario.execute(() => userDetailsStore.revokeTrustedDevice(userId, deviceId)),
    signOutAllOtherSessions: (userId: UserId) => scenario.execute(() => userDetailsStore.signOutAllOtherSessions(userId)),
  } satisfies import('../interfaces').UserDetailsRepository;

  return { auth, dashboard, housingsPortfolio, propertyDetails, onboarding, ownerDeviceAccess, houses, rooms, roomConfigurator, plans, deviceCatalog, deviceInventory, deviceInventoryDashboard, hardwareInventory, deviceInstances, devicePermissions, users, userDirectory, userDetails, credentials, audit };
}
