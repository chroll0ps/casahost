import type { RepositoryBundle } from '../repositories/repository-bundle';
import { AuthService } from './auth-service';
import { DashboardService } from './dashboard-service';
import { HousingsPortfolioService } from './housings-portfolio-service';
import { PropertyDetailsService } from './property-details-service';
import { PropertyOnboardingService } from './property-onboarding-service';
import { PlanEligibilityService } from './plan-eligibility-service';
import { RoomConfiguratorService } from './room-configurator-service';
import { DeviceInventoryService } from './device-inventory-service';
import { HardwareInventoryService } from './hardware-inventory-service';
import { OwnerDeviceAccessService } from './owner-device-access-service';
import { UserDirectoryService } from './user-directory-service';
import { UserDetailsService } from './user-details-service';

export type ApplicationServices = ReturnType<typeof createApplicationServices>;

export function createApplicationServices(repositories: RepositoryBundle) {
  const secureCredentials =
    typeof window === 'undefined' ? undefined : window.casahostDesktop?.auth;

  return {
    auth: new AuthService(repositories.auth, secureCredentials),
    dashboard: new DashboardService(repositories.dashboard),
    housingsPortfolio: new HousingsPortfolioService(repositories.housingsPortfolio),
    propertyDetails: new PropertyDetailsService(repositories.propertyDetails),
    onboarding: new PropertyOnboardingService(repositories.onboarding),
    planEligibility: new PlanEligibilityService(repositories.plans),
    roomConfigurator: new RoomConfiguratorService(repositories.roomConfigurator),
    deviceInventoryDashboard: new DeviceInventoryService(repositories.deviceInventoryDashboard),
    hardwareInventory: new HardwareInventoryService(repositories.hardwareInventory),
    ownerDeviceAccess: new OwnerDeviceAccessService(repositories.ownerDeviceAccess),
    userDirectory: new UserDirectoryService(repositories.userDirectory),
    userDetails: new UserDetailsService(repositories.userDetails),
    houses: {
      list: repositories.houses.list.bind(repositories.houses),
      getById: repositories.houses.getById.bind(repositories.houses),
      create: repositories.houses.create.bind(repositories.houses),
      update: repositories.houses.update.bind(repositories.houses),
    },
    rooms: {
      list: repositories.rooms.list.bind(repositories.rooms),
      getById: repositories.rooms.getById.bind(repositories.rooms),
      create: repositories.rooms.create.bind(repositories.rooms),
      update: repositories.rooms.update.bind(repositories.rooms),
      delete: repositories.rooms.delete.bind(repositories.rooms),
    },
    plans: repositories.plans,
    deviceCatalog: repositories.deviceCatalog,
    deviceInventory: repositories.deviceInventory,
    deviceInstances: repositories.deviceInstances,
    devicePermissions: repositories.devicePermissions,
    users: repositories.users,
    credentials: repositories.credentials,
    audit: repositories.audit,
  } as const;
}
