import type {
  AuditRepository,
  AuthRepository,
  CredentialRepository,
  DashboardRepository,
  DeviceCatalogRepository,
  DeviceInstanceRepository,
  DeviceInventoryRepository,
  DeviceInventoryDashboardRepository,
  HardwareInventoryRepository,
  DevicePermissionRepository,
  HouseRepository,
  HousingsPortfolioRepository,
  PlanRepository,
  PropertyDetailsRepository,
  OnboardingRepository,
  OwnerDeviceAccessRepository,
  RoomRepository,
  RoomConfiguratorRepository,
  UserRepository,
  UserDirectoryRepository,
  UserDetailsRepository,
} from './interfaces';

export type RepositoryBundle = {
  readonly auth: AuthRepository;
  readonly dashboard: DashboardRepository;
  readonly houses: HouseRepository;
  readonly housingsPortfolio: HousingsPortfolioRepository;
  readonly propertyDetails: PropertyDetailsRepository;
  readonly onboarding: OnboardingRepository;
  readonly ownerDeviceAccess: OwnerDeviceAccessRepository;
  readonly rooms: RoomRepository;
  readonly roomConfigurator: RoomConfiguratorRepository;
  readonly plans: PlanRepository;
  readonly deviceCatalog: DeviceCatalogRepository;
  readonly deviceInventory: DeviceInventoryRepository;
  readonly deviceInventoryDashboard: DeviceInventoryDashboardRepository;
  readonly hardwareInventory: HardwareInventoryRepository;
  readonly deviceInstances: DeviceInstanceRepository;
  readonly devicePermissions: DevicePermissionRepository;
  readonly users: UserRepository;
  readonly userDirectory: UserDirectoryRepository;
  readonly userDetails: UserDetailsRepository;
  readonly credentials: CredentialRepository;
  readonly audit: AuditRepository;
};
