import { useQuery } from '@tanstack/react-query';

import { queryKeys } from '../app/query-keys';
import { useApplicationPlatform } from './use-application-platform';
import type { HouseId, RoomId, UserId } from '../types/domain';
import type { OnboardingDraft } from '../types/onboarding-draft';
import type {
  DeviceCatalogListRequest,
  DeviceInventoryListRequest,
  DeviceInventoryDashboardFilters,
  HouseListRequest,
  RoomListRequest,
  UserListRequest,
} from '../repositories/interfaces';

export function useDashboardQuery() {
  const { services } = useApplicationPlatform();
  return useQuery({ queryKey: queryKeys.dashboard(), queryFn: services.dashboard.getSnapshot });
}

export function useDeviceInventoryDashboardQuery(filters: DeviceInventoryDashboardFilters) {
  const { services } = useApplicationPlatform();
  return useQuery({
    queryKey: queryKeys.deviceInventoryDashboard(filters),
    queryFn: () => services.deviceInventoryDashboard.getSnapshot(filters),
    placeholderData: (previous) => previous,
  });
}

export function useHardwareInventoryQuery(filters: import('../repositories/interfaces').HardwareAssetFilters) {
  const { services } = useApplicationPlatform();
  return useQuery({
    queryKey: ['hardware-inventory', filters],
    queryFn: () => services.hardwareInventory.list(filters),
    placeholderData: (previous) => previous,
  });
}

export function useHousingsPortfolioQuery() {
  const { services } = useApplicationPlatform();
  return useQuery({
    queryKey: queryKeys.housingsPortfolio(),
    queryFn: services.housingsPortfolio.getSnapshot,
  });
}

export function usePropertyDetailsQuery(houseId: string) {
  const { services } = useApplicationPlatform();
  return useQuery({
    queryKey: queryKeys.propertyDetails(houseId),
    queryFn: () => services.propertyDetails.getSnapshot(houseId),
    enabled: Boolean(houseId),
  });
}

export function usePropertyOnboardingConfigurationQuery() {
  const { services } = useApplicationPlatform();
  return useQuery({
    queryKey: queryKeys.onboardingConfiguration(),
    queryFn: services.onboarding.getConfiguration,
  });
}

export function usePlanEligibilityQuery(onboardingId: string, draft: OnboardingDraft) {
  const { services } = useApplicationPlatform();
  const selection = draft.planSelection;
  return useQuery({
    queryKey: queryKeys.planEligibility(onboardingId),
    queryFn: () => services.planEligibility.getEvaluation(onboardingId, draft, selection?.selectedPlanId, selection?.selectedModuleIds ?? []),
    enabled: Boolean(onboardingId),
  });
}

export function useHousesQuery(request: HouseListRequest) {
  const { services } = useApplicationPlatform();
  return useQuery({
    queryKey: queryKeys.houses(request),
    queryFn: () => services.houses.list(request),
  });
}

export function useHouseQuery(houseId: HouseId) {
  const { services } = useApplicationPlatform();
  return useQuery({
    queryKey: queryKeys.house(houseId),
    queryFn: () => services.houses.getById(houseId),
  });
}

export function useRoomsQuery(request: RoomListRequest) {
  const { services } = useApplicationPlatform();
  return useQuery({
    queryKey: queryKeys.rooms(request.houseId, request),
    queryFn: () => services.rooms.list(request),
  });
}

export function useRoomQuery(roomId: RoomId) {
  const { services } = useApplicationPlatform();
  return useQuery({ queryKey: queryKeys.room(roomId), queryFn: () => services.rooms.getById(roomId) });
}

export function useRoomConfiguratorQuery(propertyId: string, selectedRoomId?: string) {
  const { services } = useApplicationPlatform();
  const queryId = selectedRoomId ? `${propertyId}?roomId=${encodeURIComponent(selectedRoomId)}` : propertyId;
  return useQuery({
    queryKey: queryKeys.roomConfigurator(queryId),
    queryFn: () => services.roomConfigurator.getSnapshot(queryId),
    enabled: Boolean(propertyId),
  });
}

export function useDeviceCatalogQuery(request: DeviceCatalogListRequest) {
  const { services } = useApplicationPlatform();
  return useQuery({
    queryKey: queryKeys.deviceCatalog(request),
    queryFn: () => services.deviceCatalog.list(request),
  });
}

export function useDeviceInventoryQuery(request: DeviceInventoryListRequest) {
  const { services } = useApplicationPlatform();
  return useQuery({
    queryKey: queryKeys.deviceInventory(request),
    queryFn: () => services.deviceInventory.list(request),
  });
}

export function useInstalledDevicesQuery(houseId: HouseId) {
  const { services } = useApplicationPlatform();
  return useQuery({
    queryKey: queryKeys.installedDevices(houseId),
    queryFn: () => services.deviceInstances.listInstalledByHouse(houseId),
  });
}

export function useUsersQuery(request: UserListRequest) {
  const { services } = useApplicationPlatform();
  return useQuery({
    queryKey: queryKeys.users(request),
    queryFn: () => services.users.list(request),
  });
}

export function useUserQuery(userId: UserId) {
  const { services } = useApplicationPlatform();
  return useQuery({ queryKey: queryKeys.user(userId), queryFn: () => services.users.getById(userId) });
}

export function useDevicePermissionsQuery(userId: UserId, houseId: HouseId) {
  const { services } = useApplicationPlatform();
  return useQuery({
    queryKey: queryKeys.devicePermissions(userId, houseId),
    queryFn: () => services.devicePermissions.getPolicy(userId, houseId),
  });
}

export function useOwnerDeviceAccessQuery(userId: string, houseId?: string) {
  const { services } = useApplicationPlatform();
  return useQuery({ queryKey: queryKeys.ownerDeviceAccess(userId, houseId), queryFn: () => services.ownerDeviceAccess.getWorkspace(userId, houseId), enabled: Boolean(userId) });
}

export function useUserDirectoryQuery(filters?: import('../repositories/interfaces').UserDirectoryFilters) {
  const { services } = useApplicationPlatform();
  return useQuery({
    queryKey: queryKeys.userDirectory(filters),
    queryFn: () => services.userDirectory.getSnapshot(filters),
    placeholderData: (previous) => previous,
  });
}

export function useUserDetailsQuery(userId: string) {
  const { services } = useApplicationPlatform();
  return useQuery({
    queryKey: queryKeys.userDetails(userId),
    queryFn: () => services.userDetails.getSnapshot(userId),
    enabled: Boolean(userId),
  });
}
