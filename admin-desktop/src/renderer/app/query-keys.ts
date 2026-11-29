import type { HouseId, RoomId, UserId } from '../types/domain';
import type {
  DeviceCatalogListRequest,
  DeviceInventoryListRequest,
  HouseListRequest,
  RoomListRequest,
  UserListRequest,
} from '../repositories/interfaces';

export const queryKeys = {
  dashboard: () => ['dashboard'] as const,
  housingsPortfolio: () => ['housings', 'portfolio'] as const,
  propertyDetails: (houseId: string) => ['housings', houseId, 'details'] as const,
  onboardingConfiguration: () => ['housings', 'onboarding', 'configuration'] as const,
  planEligibility: (onboardingId: string) => ['housings', onboardingId, 'onboarding', 'plan-eligibility'] as const,
  houses: (request?: HouseListRequest) =>
    request ? (['houses', request] as const) : (['houses'] as const),
  house: (houseId: HouseId) => ['house', houseId] as const,
  rooms: (houseId: HouseId, request?: RoomListRequest) =>
    request ? (['rooms', houseId, request] as const) : (['rooms', houseId] as const),
  room: (roomId: RoomId) => ['room', roomId] as const,
  roomConfigurator: (roomId: string) => ['room-configurator', roomId] as const,
  deviceCatalog: (request?: DeviceCatalogListRequest) =>
    request ? (['device-catalog', request] as const) : (['device-catalog'] as const),
  deviceInventory: (request?: DeviceInventoryListRequest) =>
    request ? (['device-inventory', request] as const) : (['device-inventory'] as const),
  deviceInventoryDashboard: (filters: import('../repositories/interfaces').DeviceInventoryDashboardFilters) =>
    ['device-inventory-dashboard', filters] as const,
  installedDevices: (houseId: HouseId) => ['installed-devices', houseId] as const,
  users: (request?: UserListRequest) =>
    request ? (['users', request] as const) : (['users'] as const),
  user: (userId: UserId) => ['user', userId] as const,
  devicePermissions: (userId: UserId, houseId: HouseId) =>
    ['device-permissions', userId, houseId] as const,
  ownerDeviceAccess: (userId: string, houseId?: string) => ['owner-device-access', userId, houseId ?? 'default'] as const,
  userDirectory: (filters?: import('../repositories/interfaces').UserDirectoryFilters) =>
    filters ? (['user-directory', filters] as const) : (['user-directory'] as const),
  userDetails: (userId: string) => ['user-details', userId] as const,
} as const;
