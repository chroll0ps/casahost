import { createHashRouter, Navigate, type RouteObject } from 'react-router-dom';

import { FoundationPlaceholder } from '../components/foundation-placeholder';
import { GlobalAdminShell } from '../components/layout/global-admin-shell';
import { DashboardPage } from '../pages/dashboard-page';
import { DesignSystemPreview } from '../pages/design-system-preview';
import { DeviceInventoryPage } from '../pages/device-inventory-page';
import { HousingsPortfolioPage } from '../pages/housings-portfolio-page';
import { LoginPage } from '../pages/login-page';
import { OwnerDevicePermissionsPage } from '../pages/owner-device-permissions-page';
import { PermissionSimulatorPage } from '../pages/permission-simulator-page';
import { PlanTierPage } from '../pages/plan-tier-page';
import { PropertyDetailsPage } from '../pages/property-details-page';
import { PropertyOnboardingFlowPage } from '../pages/property-onboarding-flow-page';
import { PropertyOnboardingPage } from '../pages/property-onboarding-page';
import { RoomConfiguratorPage } from '../pages/room-configurator-page';
import { UserDetailsPage } from '../pages/user-details-page';
import { VIPUserDirectoryPage } from '../pages/vip-user-directory-page';

export type AppRouteDefinition = {
  readonly path: string;
  readonly label: string;
};

export const appRouteDefinitions = [
  { path: '/admin/login', label: 'Administrator login' },
  { path: '/admin/dashboard', label: 'Operations dashboard' },
  { path: '/admin/housings', label: 'Properties' },
  { path: '/admin/housings/new', label: 'New property' },
  { path: '/admin/housings/:houseId', label: 'Property details' },
  { path: '/admin/housings/:houseId/onboarding/property', label: 'Property onboarding profile' },
  { path: '/admin/housings/:houseId/onboarding/plan', label: 'Property onboarding plan' },
  { path: '/admin/housings/:houseId/onboarding/rooms', label: 'Property onboarding rooms' },
  { path: '/admin/housings/:houseId/onboarding/controllers', label: 'Property onboarding controllers' },
  { path: '/admin/housings/:houseId/onboarding/devices', label: 'Property onboarding devices' },
  { path: '/admin/housings/:houseId/onboarding/bindings', label: 'Property onboarding bindings' },
  { path: '/admin/housings/:houseId/onboarding/activation', label: 'Property activation' },
  { path: '/admin/housings/:houseId/rooms', label: 'Room directory' },
  { path: '/admin/rooms', label: 'Rooms' },
  { path: '/admin/rooms/:roomId', label: 'Room details' },
  { path: '/admin/devices', label: 'Device inventory' },
  { path: '/admin/users', label: 'Users' },
  { path: '/admin/users/:userId', label: 'User details' },
  { path: '/admin/users/:userId/device-permissions', label: 'Owner device permissions' },
  { path: '/admin/diagnostics/permission-simulator', label: 'Permission simulator' },
] as const satisfies readonly AppRouteDefinition[];

const implementedPaths = new Set([
  '/admin/dashboard',
  '/admin/housings',
  '/admin/housings/new',
  '/admin/housings/:houseId',
  '/admin/housings/:houseId/onboarding/property',
  '/admin/housings/:houseId/onboarding/plan',
  '/admin/housings/:houseId/onboarding/rooms',
  '/admin/housings/:houseId/onboarding/controllers',
  '/admin/housings/:houseId/onboarding/devices',
  '/admin/housings/:houseId/onboarding/bindings',
  '/admin/housings/:houseId/onboarding/activation',
  '/admin/housings/:houseId/rooms',
  '/admin/rooms',
  '/admin/rooms/:roomId',
  '/admin/devices',
  '/admin/users',
  '/admin/users/:userId',
  '/admin/users/:userId/device-permissions',
  '/admin/diagnostics/permission-simulator',
]);

export function createRouteObjects(): RouteObject[] {
  const placeholderRoutes: RouteObject[] = appRouteDefinitions
    .filter(({ path }) => path !== '/admin/login' && !implementedPaths.has(path))
    .map(({ path, label }) => ({
      path: path.replace('/admin/', ''),
      element: <FoundationPlaceholder routeLabel={label} />,
    }));

  return [
    { path: '/admin/login', element: <LoginPage /> },
    {
      path: '/admin',
      element: <GlobalAdminShell />,
      children: [
        { path: 'dashboard', element: <DashboardPage /> },
        { path: 'housings', element: <HousingsPortfolioPage /> },
        { path: 'housings/new', element: <PropertyOnboardingPage /> },
        { path: 'housings/:houseId', element: <PropertyDetailsPage /> },
        { path: 'housings/:houseId/onboarding/property', element: <PropertyOnboardingPage /> },
        { path: 'housings/:houseId/onboarding/plan', element: <PlanTierPage /> },
        { path: 'housings/:houseId/onboarding/rooms', element: <PropertyOnboardingFlowPage /> },
        { path: 'housings/:houseId/onboarding/controllers', element: <PropertyOnboardingFlowPage /> },
        { path: 'housings/:houseId/onboarding/devices', element: <PropertyOnboardingFlowPage /> },
        { path: 'housings/:houseId/onboarding/bindings', element: <PropertyOnboardingFlowPage /> },
        { path: 'housings/:houseId/onboarding/activation', element: <PropertyOnboardingFlowPage /> },
        { path: 'housings/:houseId/rooms', element: <RoomConfiguratorPage /> },
        { path: 'rooms', element: <Navigate replace to="/admin/housings/house-oceanic/rooms" /> },
        { path: 'rooms/:roomId', element: <RoomConfiguratorPage /> },
        { path: 'devices', element: <DeviceInventoryPage /> },
        { path: 'users', element: <VIPUserDirectoryPage /> },
        { path: 'users/:userId', element: <UserDetailsPage /> },
        { path: 'users/:userId/device-permissions', element: <OwnerDevicePermissionsPage /> },
        { path: 'permissions', element: <Navigate replace to="/admin/users/usr-nadia-amrani/device-permissions?houseId=house-oceanic" /> },
        { path: 'diagnostics/permission-simulator', element: <PermissionSimulatorPage /> },
        { path: 'design-system', element: <DesignSystemPreview /> },
        ...placeholderRoutes,
        { path: '*', element: <Navigate replace to="/admin/login" /> },
      ],
    },
    { path: '*', element: <Navigate replace to="/admin/login" /> },
  ];
}

export function createAppRouter() {
  return createHashRouter(createRouteObjects());
}
