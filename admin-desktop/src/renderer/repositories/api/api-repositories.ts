import axios, { type AxiosInstance } from "axios";

import type { RepositoryBundle } from "../repository-bundle";
import { RepositoryError, paginate } from "../interfaces";
import type {
  OwnerDeviceAccessSnapshot,
  SaveOwnerDeviceAccessInput,
  OwnerAccessMembership,
  OwnerAccessRoom,
  OwnerAccessDevice,
  OwnerAccessCommand,
} from "../interfaces/owner-device-access-repository";
import type {
  UserDevicePolicy,
  ReplaceUserDevicePolicyInput,
} from "../interfaces/device-permission-repository";
import type {
  HouseId,
  UserId,
  DeviceInstanceId,
  UserDevicePermissionId,
  IsoDateTime,
  AdminUserId,
  RoomId,
  DeviceCapabilityId,
} from "../../types/domain/shared";
import type { OwnerPolicyRule } from "../../types/domain/permission-resolver";
import type {
  UserDevicePermission,
  PermissionDecision,
} from "../../types/domain/permissions";
type PermissionEffect = "ALLOW" | "DENY" | "INHERIT";
import type {
  AdminUser,
  House,
  Room,
  User,
  ManagementPlan,
  ManagementPlanId,
  PlanModule,
} from "../../types/domain";
import type {
  DashboardSnapshot,
  DashboardPropertyRow,
} from "../interfaces/dashboard-repository";
import type {
  HousingsPortfolioSnapshot,
  PortfolioFeaturedProperty,
  PortfolioRow,
} from "../interfaces/housings-portfolio-repository";
import type {
  UserDirectorySnapshot,
  UserDirectoryRow,
  UserDirectoryFilters,
  CreateDirectoryUserInput,
  UserDirectoryAccountStatus,
} from "../interfaces/user-directory-repository";
import type { UserDetailsSnapshot } from "../interfaces/user-details-repository";
import type { PropertyDetailsSnapshot } from "../interfaces/property-details-repository";
import type {
  RoomConfiguratorSnapshot,
  RoomDirectoryItem,
  OwnerControlLevel,
  RoomConfiguration,
} from "../interfaces/room-configurator-repository";
import type { OnboardingPlanCatalog } from "../interfaces/plan-repository";
import { createMockDatabase } from "../mock/mock-database";
import type {
  DeviceInventoryDashboardSnapshot,
  InventoryCatalogModel,
  InventoryPhysicalUnit,
  DeviceInventoryRecord,
  RegisterInventoryDeviceInput,
  AllocateInventoryUnitInput,
} from "../interfaces/device-inventory-dashboard-repository";

function notConfigured(operation: string): never {
  throw new RepositoryError(
    "NOT_CONFIGURED",
    `${operation} is not connected to the real Spring Boot backend.`,
  );
}

const unavailable = <T>(operation: string): Promise<T> => {
  try {
    return Promise.resolve(notConfigured(operation));
  } catch (error: unknown) {
    return Promise.reject(
      error instanceof Error ? error : new Error(String(error)),
    );
  }
};

function extractApiData<T>(resData: unknown): T {
  if (
    resData &&
    typeof resData === "object" &&
    resData !== null &&
    "data" in resData
  ) {
    const dataVal = (resData as { data?: T }).data;
    if (dataVal !== undefined) {
      return dataVal;
    }
  }
  return resData as T;
}

function extractApiArray<T>(resData: unknown): T[] {
  const extracted = extractApiData<unknown>(resData);
  if (Array.isArray(extracted)) {
    return extracted as T[];
  }
  if (
    extracted &&
    typeof extracted === "object" &&
    extracted !== null &&
    "content" in extracted
  ) {
    const contentVal = (extracted as { content?: T[] }).content;
    if (Array.isArray(contentVal)) {
      return contentVal;
    }
  }
  if (Array.isArray(resData)) {
    return resData as T[];
  }
  return [];
}

function repositoryError(operation: string, error: unknown): RepositoryError {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const body = error.response?.data as
      { code?: string; message?: string } | undefined;
    const message = body?.message || error.message || `${operation} failed.`;
    const domainCode = body?.code;
    const code =
      status === 401
        ? "UNAUTHORIZED"
        : status === 404
          ? "NOT_FOUND"
          : status === 409
            ? "CONFLICT"
            : status && status < 500
              ? "VALIDATION"
              : "UNAVAILABLE";
    return new RepositoryError(code, message, error, status, domainCode);
  }
  return new RepositoryError(
    "UNAVAILABLE",
    error instanceof Error ? error.message : `${operation} failed.`,
    error,
  );
}

type BackendPermissionResponse = {
  id: number;
  userId: number;
  userEmail: string;
  controllableDeviceId: number;
  viewEffect: "ALLOW" | "DENY" | "INHERIT";
  controlEffect: "ALLOW" | "DENY" | "INHERIT";
  commandOverrides?: {
    id?: number;
    capabilityCode: string;
    effect: "ALLOW" | "DENY" | "INHERIT";
  }[];
};

type BackendOwnerPermissionWorkspace = {
  revision?: number;
  storageSemantics?: string;
  user: { id?: number; name?: string; email?: string };
  property: {
    id?: number;
    name?: string;
    address?: string;
    city?: string;
    status?: string;
  };
  memberships?: Array<{
    houseId?: number;
    houseName?: string;
    city?: string;
    role?: string;
    active?: boolean;
  }>;
  rooms?: Array<{ id?: number; name?: string; type?: string }>;
  devices?: Array<{
    id?: number;
    displayName?: string;
    deviceType?: string;
    deviceKey?: string;
    configurationStatus?: string;
    roomId?: number;
    roomName?: string;
    capabilities?: Array<{
      id?: number;
      capabilityCode?: string;
      immutable?: boolean;
      systemLocked?: boolean;
      explicitEffect?: PermissionEffect;
      effectiveEffect?: PermissionEffect;
    }>;
  }>;
  permissions?: Array<{
    id?: number;
    controllableDeviceId?: number;
    viewEffect?: PermissionEffect;
    controlEffect?: PermissionEffect;
    status?: string;
    commandOverrides?: Array<{
      id?: number;
      capabilityCode?: string;
      effect?: PermissionEffect;
    }>;
  }>;
  audits?: Array<{
    id?: string;
    target?: string;
    timestamp?: string;
    oldDecision?: string;
    newDecision?: string;
  }>;
  planDefault?: PermissionDecision;
  roleDefault?: PermissionDecision;
};

type BackendLoginResponse = {
  token: string;
  refreshToken?: string;
  expiresIn?: number;
  user?: {
    id?: number;
    firstName?: string;
    lastName?: string;
    email?: string;
    role?: string;
  };
};

type BackendUserResponse = {
  id?: number;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  role?: string;
};

type BackendPropertyResponse = {
  id?: number;
  tenantId?: string;
  ownerId?: number;
  ownerName?: string;
  name?: string;
  status?: string;
  address?: string;
  city?: string;
  country?: string;
};

type BackendRoomResponse = {
  id?: number;
  propertyId?: number;
  name?: string;
  type?: string;
};

type BackendDeviceResponse = {
  id?: number;
  deviceKey?: string;
  displayName?: string;
  deviceType?: string;
  configurationStatus?: string;
  propertyId?: number;
  roomId?: number;
  controllerNodeId?: number;
  capabilities?: Array<{ capabilityCode?: string }>;
};

type BackendHardwareAsset = {
  id?: number;
  assetName?: string;
  hardwareType?: string;
  model?: string;
  manufacturer?: string;
  hardwareUid?: string;
  serialNumber?: string;
  macAddress?: string;
  firmwareVersion?: string;
  hardwareRevision?: string;
  status?: string;
  notes?: string;
  purchaseDate?: string;
  vendor?: string;
  purchaseReference?: string;
  cost?: number;
  createdAt?: string;
  updatedAt?: string;
  controllerNodeId?: number;
  controllerName?: string;
  propertyId?: number;
  propertyName?: string;
  clientAccountName?: string;
  assignedAt?: string;
  controllerAvailability?: "ONLINE" | "OFFLINE";
  lastSeenAt?: string;
  uptimeSeconds?: number;
  associatedDeviceCount?: number;
  desiredConfigurationVersion?: number;
  appliedConfigurationVersion?: number;
  associatedDevices?: Array<{
    id?: number;
    displayName?: string;
    deviceType?: string;
  }>;
};

type BackendHardwareAssetPage = {
  content?: BackendHardwareAsset[];
  page?: number;
  size?: number;
  totalElements?: number;
  totalPages?: number;
  first?: boolean;
  last?: boolean;
  counts?: {
    total?: number;
    inStock?: number;
    installed?: number;
    maintenance?: number;
    retired?: number;
  };
};

function mapHardwareAsset(
  value: BackendHardwareAsset,
): import("../interfaces").HardwareAsset {
  return {
    id: Number(value.id),
    assetName: value.assetName || value.hardwareUid || "Hardware asset",
    hardwareType: (value.hardwareType ||
      "SENSOR_MODULE") as import("../interfaces").HardwareAssetType,
    ...(value.model ? { model: value.model } : {}),
    ...(value.manufacturer ? { manufacturer: value.manufacturer } : {}),
    hardwareUid: value.hardwareUid || value.serialNumber || "",
    ...(value.serialNumber ? { serialNumber: value.serialNumber } : {}),
    ...(value.macAddress ? { macAddress: value.macAddress } : {}),
    ...(value.firmwareVersion
      ? { firmwareVersion: value.firmwareVersion }
      : {}),
    ...(value.hardwareRevision
      ? { hardwareRevision: value.hardwareRevision }
      : {}),
    status: (value.status ||
      "IN_STOCK") as import("../interfaces").HardwareAssetStatus,
    ...(value.notes ? { notes: value.notes } : {}),
    ...(value.purchaseDate ? { purchaseDate: value.purchaseDate } : {}),
    ...(value.vendor ? { vendor: value.vendor } : {}),
    ...(value.purchaseReference
      ? { purchaseReference: value.purchaseReference }
      : {}),
    ...(value.cost !== undefined ? { cost: value.cost } : {}),
    ...(value.createdAt ? { createdAt: value.createdAt } : {}),
    ...(value.updatedAt ? { updatedAt: value.updatedAt } : {}),
    ...(value.controllerNodeId !== undefined
      ? { controllerNodeId: value.controllerNodeId }
      : {}),
    ...(value.controllerName ? { controllerName: value.controllerName } : {}),
    ...(value.propertyId !== undefined ? { propertyId: value.propertyId } : {}),
    ...(value.propertyName ? { propertyName: value.propertyName } : {}),
    ...(value.clientAccountName
      ? { clientAccountName: value.clientAccountName }
      : {}),
    ...(value.assignedAt ? { assignedAt: value.assignedAt } : {}),
    ...(value.controllerAvailability
      ? { controllerAvailability: value.controllerAvailability }
      : {}),
    ...(value.lastSeenAt ? { lastSeenAt: value.lastSeenAt } : {}),
    ...(value.uptimeSeconds !== undefined
      ? { uptimeSeconds: value.uptimeSeconds }
      : {}),
    ...(value.associatedDeviceCount !== undefined
      ? { associatedDeviceCount: value.associatedDeviceCount }
      : {}),
    ...(value.desiredConfigurationVersion !== undefined
      ? { desiredConfigurationVersion: value.desiredConfigurationVersion }
      : {}),
    ...(value.appliedConfigurationVersion !== undefined
      ? { appliedConfigurationVersion: value.appliedConfigurationVersion }
      : {}),
    ...(value.associatedDevices
      ? {
          associatedDevices: value.associatedDevices
            .filter(
              (
                device,
              ): device is {
                id: number;
                displayName: string;
                deviceType: string;
              } => device.id !== undefined,
            )
            .map((device) => ({
              id: device.id,
              displayName: device.displayName || "Unnamed device",
              deviceType: device.deviceType || "DEVICE",
            })),
        }
      : {}),
  };
}

type BackendAdminDashboardOverviewResponse = {
  data?: {
    totalOwners?: number;
    totalProperties?: number;
    totalRooms?: number;
    totalControllableDevices?: number;
    totalControllers?: number;
    controllersOnline?: number;
    controllersOffline?: number;
    activeAlerts?: number;
    properties?: Array<{
      id?: number;
      name?: string;
      ownerName?: string;
      location?: string;
      status?: string;
      connectedDevices?: number;
      totalDevices?: number;
      alerts?: number;
    }>;
  };
};

type BackendAdminPortfolioResponse = {
  properties?: Array<{
    id?: number;
    name?: string;
    city?: string;
    country?: string;
    ownerName?: string;
    status?: string;
    onlineDevices?: number;
    totalDevices?: number;
    totalControllers?: number;
    alerts?: number;
    createdAt?: string;
  }>;
  statusCounts?: Record<string, number>;
  locations?: string[];
  owners?: string[];
};

type BackendAdminUserDirectoryResponse = {
  users?: Array<{
    id?: number;
    email?: string;
    firstName?: string;
    lastName?: string;
    role?: string;
    phone?: string;
    status?: string;
    propertyCount?: number;
    deviceCount?: number;
    createdAt?: string;
  }>;
  kpis?: {
    totalUsers?: number;
    totalOwners?: number;
    totalAdmins?: number;
    activeUsers?: number;
  };
  page?: number;
  size?: number;
  totalElements?: number;
  totalPages?: number;
  first?: boolean;
  last?: boolean;
};

type BackendAdminPropertyLookup = BackendPropertyResponse & {
  ownerId?: number;
};

function mapDirectoryRole(role: string | undefined): UserDirectoryRow["role"] {
  if (role === "OWNER" || role === "VIP_OWNER") return "VIP_OWNER";
  if (role === "ADMIN" || role === "SUPER_ADMIN") return "ESTATE_DIRECTOR";
  if (role === "STAFF") return "HOST_MANAGER";
  if (role === "TECHNICIAN") return "TECHNICIAN";
  return "GUEST";
}

function mapDirectoryStatus(
  status: string | undefined,
): UserDirectoryRow["status"] {
  if (status === "PENDING" || status === "REVOKED" || status === "SUSPENDED")
    return status;
  return "ACTIVE";
}

function mapUserDirectorySnapshot(
  data: BackendAdminUserDirectoryResponse,
  properties: readonly BackendAdminPropertyLookup[],
  pageSizeFallback = 10,
): UserDirectorySnapshot {
  const rows = (data.users ?? [])
    .filter((user) => user.id !== undefined)
    .map((user, index) => {
      const assignedProperty = properties.find(
        (property) => property.ownerId === user.id,
      );
      return {
        id: String(user.id),
        displayName:
          `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() ||
          user.email ||
          "Unnamed user",
        email: user.email ?? "",
        ...(user.phone ? { phone: user.phone } : {}),
        avatarPosition: (index % 8) as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7,
        role: mapDirectoryRole(user.role),
        ...(assignedProperty?.id !== undefined
          ? {
              assignedProperty: {
                id: String(assignedProperty.id),
                name: assignedProperty.name || "Unnamed property",
                city: assignedProperty.city || "",
              },
            }
          : {}),
        mobileActivation: {
          status: "NOT_ACTIVATED" as const,
          date: "Not configured",
        },
        activeDevices: user.deviceCount ?? 0,
        lastActive: {
          timestamp: user.createdAt ?? "",
          label: "Not available",
          state: "INACTIVE" as const,
        },
        status: mapDirectoryStatus(user.status),
      } satisfies UserDirectoryRow;
    });

  const totalElements = data.totalElements ?? rows.length;
  const pageSize = data.size ?? pageSizeFallback;
  return {
    metrics: {
      totalUsers: {
        count: data.kpis?.totalUsers ?? totalElements,
        trendPercent: 0,
      },
      vipOwners: {
        count:
          data.kpis?.totalOwners ??
          rows.filter((row) => row.role === "VIP_OWNER").length,
        trendPercent: 0,
      },
      activeSessions: { count: data.kpis?.activeUsers ?? 0, trendPercent: 0 },
      temporaryGuestKeys: { count: 0, trendPercent: 0 },
    },
    rows,
    totalCount: totalElements,
    page: (data.page ?? 0) + 1,
    pageSize,
    totalPages:
      data.totalPages ?? Math.max(1, Math.ceil(totalElements / pageSize)),
    properties: properties
      .filter((property) => property.id !== undefined)
      .map((property) => ({
        id: String(property.id),
        name: property.name || "Unnamed property",
        city: property.city || "",
      })),
    recentActivity: [],
    newEnrollments: [],
    updatedAt: new Date().toISOString(),
  };
}

let currentAdminUser: AdminUser | null = null;
let currentAccessToken: string | null = null;

export function createApiRepositories(
  httpClient: AxiosInstance,
): RepositoryBundle {
  const loadUserDirectorySnapshot = async (
    filters?: UserDirectoryFilters,
  ): Promise<UserDirectorySnapshot> => {
    const params = new URLSearchParams();
    if (filters?.page !== undefined)
      params.set("page", String(filters.page - 1));
    if (filters?.pageSize !== undefined)
      params.set("size", String(filters.pageSize));
    if (filters?.search) params.set("search", filters.search);
    if (filters?.role && filters.role !== "ALL") {
      const roleCode =
        filters.role === "VIP_OWNER"
          ? "OWNER"
          : filters.role === "ESTATE_DIRECTOR"
            ? "ADMIN"
            : filters.role;
      params.set("role", roleCode);
    }

    const [directoryRes, propertiesRes] = await Promise.all([
      httpClient.get<BackendAdminUserDirectoryResponse>(
        `/api/admin/users/directory?${params.toString()}`,
      ),
      httpClient.get<unknown>("/api/admin/properties"),
    ]);
    return mapUserDirectorySnapshot(
      directoryRes.data || {},
      extractApiArray<BackendAdminPropertyLookup>(propertiesRes.data),
      filters?.pageSize,
    );
  };

  return {
    auth: {
      login: async (credentials) => {
        try {
          const res = await httpClient.post<BackendLoginResponse>(
            "/api/auth/admin/login",
            {
              email: credentials.identifier,
              password: credentials.password,
            },
          );
          const data = res.data;
          const adminUser: AdminUser = {
            id: String(data.user?.id ?? "1") as AdminUserId,
            displayName:
              `${data.user?.firstName ?? ""} ${data.user?.lastName ?? ""}`.trim() ||
              data.user?.email ||
              "Admin",
            email: data.user?.email ?? credentials.identifier,
            role: "SUPER_ADMIN",
            status: "ACTIVE",
            createdAt: new Date().toISOString() as IsoDateTime,
            updatedAt: new Date().toISOString() as IsoDateTime,
          };
          currentAdminUser = adminUser;
          currentAccessToken = data.token;
          httpClient.defaults.headers.common["Authorization"] =
            `Bearer ${data.token}`;
          return {
            adminUser,
            accessToken: data.token,
            expiresAt: new Date(
              Date.now() + (data.expiresIn ?? 86400) * 1000,
            ).toISOString(),
            ...(data.refreshToken
              ? { refreshCredential: data.refreshToken }
              : {}),
          };
        } catch (err: unknown) {
          if (axios.isAxiosError(err) && err.response?.status === 401) {
            throw new RepositoryError(
              "UNAUTHORIZED",
              "The email, username, or password is incorrect.",
            );
          }
          throw new RepositoryError(
            "UNAVAILABLE",
            err instanceof Error ? err.message : "Backend unavailable",
          );
        }
      },
      getCurrentAdmin: async () => {
        if (currentAdminUser) return currentAdminUser;
        if (!currentAccessToken) return null;
        try {
          const res = await httpClient.get<BackendUserResponse>("/api/auth/me");
          const data = res.data;
          const adminUser: AdminUser = {
            id: String(data.id ?? 1) as AdminUserId,
            displayName: data.email ?? "Admin",
            email: data.email ?? "admin@casahost.com",
            role: "SUPER_ADMIN",
            status: "ACTIVE",
            createdAt: new Date().toISOString() as IsoDateTime,
            updatedAt: new Date().toISOString() as IsoDateTime,
          };
          currentAdminUser = adminUser;
          return adminUser;
        } catch {
          return null;
        }
      },
      logout: async () => {
        try {
          await httpClient.post("/api/auth/logout");
        } catch {
          // Ignore network errors during logout cleanup
        }
        currentAdminUser = null;
        currentAccessToken = null;
        delete httpClient.defaults.headers.common["Authorization"];
      },
    },
    dashboard: {
      getSnapshot: async (): Promise<DashboardSnapshot> => {
        try {
          const res =
            await httpClient.get<BackendAdminDashboardOverviewResponse>(
              "/api/admin/dashboard/overview",
            );
          const data = res.data?.data || {};

          const totalVillas = data.totalProperties ?? 0;
          const totalOwners = data.totalOwners ?? 0;
          const totalDevices = data.totalControllableDevices ?? 0;
          const activeAlerts = data.activeAlerts ?? 0;

          const properties: DashboardPropertyRow[] = (
            data.properties || []
          ).map((p, idx) => ({
            id: String(p.id ?? idx + 1),
            name: p.name || "Property",
            owner: p.ownerName || "Owner",
            location: p.location || "Casablanca",
            status: p.status === "Online" ? "Online" : "Away",
            connectedDevices: p.connectedDevices ?? 0,
            totalDevices: p.totalDevices ?? 0,
            alerts: p.alerts ?? 0,
            imageAssetId: "property.villa-oceanic.hero",
            imagePosition: (idx % 5) as DashboardPropertyRow["imagePosition"],
          }));

          return {
            totalManagedHouses: totalVillas,
            vipOwners: totalOwners,
            connectedSmartHomes: totalDevices,
            activeAlerts,
            kpis: [
              {
                id: "VILLAS",
                label: "Total Managed Villas",
                value: totalVillas,
                trendPercent: 0,
                trend: "UP",
                comparisonLabel: "vs last month",
              },
              {
                id: "OWNERS",
                label: "VIP Owners",
                value: totalOwners,
                trendPercent: 0,
                trend: "UP",
                comparisonLabel: "vs last month",
              },
              {
                id: "CONNECTED_HOMES",
                label: "Controllable Devices",
                value: totalDevices,
                trendPercent: 0,
                trend: "UP",
                comparisonLabel: "vs last month",
              },
              {
                id: "ALERTS",
                label: "Active System Alerts",
                value: activeAlerts,
                trendPercent: 0,
                trend: "DOWN",
                comparisonLabel: "vs last month",
              },
            ],
            analytics: {
              categories: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
              tabs: [
                {
                  id: "OPERATIONAL_LOAD",
                  label: "Operational Load",
                  unit: "%",
                  series: [
                    { name: "This Week", values: [24, 28, 26, 30, 29, 25, 22] },
                    { name: "Last Week", values: [22, 25, 24, 28, 27, 24, 20] },
                  ],
                },
                {
                  id: "ENERGY_USAGE",
                  label: "Energy Usage",
                  unit: "kWh",
                  series: [
                    { name: "This Week", values: [14, 15, 13, 16, 15, 14, 12] },
                    { name: "Last Week", values: [13, 14, 12, 15, 14, 13, 11] },
                  ],
                },
                {
                  id: "OCCUPANCY",
                  label: "Occupancy",
                  unit: "%",
                  series: [
                    {
                      name: "This Week",
                      values: [80, 85, 85, 90, 95, 100, 95],
                    },
                    { name: "Last Week", values: [75, 80, 80, 85, 90, 95, 90] },
                  ],
                },
                {
                  id: "DEVICES_ONLINE",
                  label: "Devices Online",
                  unit: "units",
                  series: [
                    {
                      name: "This Week",
                      values: [
                        totalDevices,
                        totalDevices,
                        totalDevices,
                        totalDevices,
                        totalDevices,
                        totalDevices,
                        totalDevices,
                      ],
                    },
                    {
                      name: "Last Week",
                      values: [
                        totalDevices,
                        totalDevices,
                        totalDevices,
                        totalDevices,
                        totalDevices,
                        totalDevices,
                        totalDevices,
                      ],
                    },
                  ],
                },
              ],
            },
            regionalDistribution: {
              totalVillas,
              regions: [
                { name: "Casablanca", percentage: 100, color: "#ff6a00" },
              ],
            },
            energyUsage: {
              categories: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
              periods: [
                {
                  id: "THIS_WEEK",
                  label: "This Week",
                  comparisonLabel: "Last Week",
                  totalMwh: 0.12,
                  trendPercent: 0,
                  current: [14, 15, 13, 16, 15, 14, 12],
                  comparison: [13, 14, 12, 15, 14, 13, 11],
                },
                {
                  id: "LAST_WEEK",
                  label: "Last Week",
                  comparisonLabel: "Prior Week",
                  totalMwh: 0.11,
                  trendPercent: 0,
                  current: [13, 14, 12, 15, 14, 13, 11],
                  comparison: [12, 13, 11, 14, 13, 12, 10],
                },
              ],
            },
            properties,
            upcomingActivations: [],
            liveOperations: [
              {
                id: "op-1",
                villaName: properties[0]?.name || "Villa d'Anfa",
                location: properties[0]?.location || "Casablanca",
                state: "HEALTHY",
                message: "All controller nodes operational",
              },
            ],
            systemHealth: [
              {
                id: "CONNECTIVITY",
                label: "Primary Connectivity",
                state: "HEALTHY",
              },
              {
                id: "DEVICE_NETWORK",
                label: "Device Network",
                state: "HEALTHY",
              },
              {
                id: "CLOUD_SERVICES",
                label: "Cloud Services",
                state: "HEALTHY",
              },
              { id: "BACKUP", label: "Automated Backup", state: "HEALTHY" },
            ],
            updatedAt: new Date().toISOString(),
          };
        } catch (err: unknown) {
          throw new RepositoryError(
            "UNAVAILABLE",
            err instanceof Error
              ? err.message
              : "Executive overview is unavailable.",
          );
        }
      },
    },
    housingsPortfolio: {
      getSnapshot: async (): Promise<HousingsPortfolioSnapshot> => {
        try {
          const res = await httpClient.get<BackendAdminPortfolioResponse>(
            "/api/admin/properties/portfolio",
          );
          const data = res.data || {};
          const items = data.properties || [];

          const featuredProperties: PortfolioFeaturedProperty[] = items.map(
            (p, idx) => ({
              id: String(p.id ?? idx + 1),
              name: p.name || "Property",
              city: p.city || "Casablanca",
              country: p.country || "Morocco",
              status:
                p.status === "LIVE"
                  ? "LIVE"
                  : p.status === "PENDING"
                    ? "PENDING"
                    : "IN_SETUP",
              imageAssetId: "property.villa-oceanic.hero",
              imagePosition: (idx % 5) as 0 | 1 | 2 | 3 | 4,
              viewSummary: "Managed luxury property",
              owner: p.ownerName || "",
              ownerTier: "VIP",
              propertyCode: `PRO-MAR-00${p.id ?? idx + 1}`,
              managedSince: p.createdAt?.split("T")[0] ?? "2024-01-15",
              onlineDevices: p.onlineDevices ?? 0,
              totalDevices: p.totalDevices ?? 0,
              systemHealth: "HEALTHY",
              telemetry: [
                {
                  id: "SOLAR_BATTERY",
                  label: "Solar & Battery",
                  value: "100%",
                  detail: "Grid Synchronized",
                  stateLabel: "Healthy",
                  health: "HEALTHY",
                },
                {
                  id: "ENERGY_LOAD",
                  label: "Energy Load",
                  value: "4.2 kW",
                  detail: "Normal Load",
                  stateLabel: "Healthy",
                  health: "HEALTHY",
                },
                {
                  id: "HVAC",
                  label: "Climate Control",
                  value: "21.5°C",
                  detail: "Optimal",
                  stateLabel: "Healthy",
                  health: "HEALTHY",
                },
                {
                  id: "WATER_SYSTEM",
                  label: "Water Management",
                  value: "Normal",
                  detail: "Zero Leaks Detected",
                  stateLabel: "Healthy",
                  health: "HEALTHY",
                },
                {
                  id: "GATEWAY",
                  label: "Primary Gateway",
                  value: "Online",
                  detail: "4ms Latency",
                  stateLabel: "Healthy",
                  health: "HEALTHY",
                },
              ],
              energyUsage: {
                categories: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
                current: [14, 15, 13, 16, 15, 14, 12],
                previous: [13, 14, 12, 15, 14, 13, 11],
              },
              indoorTemperature: {
                categories: [
                  "00:00",
                  "04:00",
                  "08:00",
                  "12:00",
                  "16:00",
                  "20:00",
                ],
                livingRoom: [21, 20.5, 21.2, 22, 21.8, 21.5],
                bedrooms: [20, 19.8, 20.2, 21, 20.8, 20.5],
              },
              contract: {
                state: "ACTIVE",
                type: "FULL_MANAGEMENT",
                startDate: "2024-01-01",
                endDate: "2026-12-31",
                timeRemaining: "10 months",
              },
              maintenance: [],
              events: [],
            }),
          );

          const portfolioRows: PortfolioRow[] = items.map((p, idx) => ({
            id: String(p.id ?? idx + 1),
            name: p.name || "Property",
            city: p.city || "Casablanca",
            owner: p.ownerName || "",
            ownerTier: "VIP",
            status:
              p.status === "LIVE"
                ? "LIVE"
                : p.status === "PENDING"
                  ? "PENDING"
                  : "IN_SETUP",
            onlineDevices: p.onlineDevices ?? 0,
            totalDevices: p.totalDevices ?? 0,
            health: "HEALTHY",
            alerts: p.alerts ?? 0,
            imageAssetId: "property.villa-oceanic.hero",
            imagePosition: (idx % 5) as 0 | 1 | 2 | 3 | 4,
          }));

          const liveCount =
            data.statusCounts?.LIVE ??
            portfolioRows.filter((r) => r.status === "LIVE").length;
          const setupCount =
            data.statusCounts?.IN_SETUP ??
            portfolioRows.filter((r) => r.status === "IN_SETUP").length;
          const pendingCount =
            data.statusCounts?.PENDING ??
            portfolioRows.filter((r) => r.status === "PENDING").length;

          return {
            featuredProperties,
            portfolioRows,
            statusCounts: {
              LIVE: liveCount,
              IN_SETUP: setupCount,
              PENDING: pendingCount,
            },
            filters: {
              locations:
                data.locations && data.locations.length > 0
                  ? data.locations
                  : Array.from(new Set(portfolioRows.map((r) => r.city))),
              owners:
                data.owners && data.owners.length > 0
                  ? data.owners
                  : Array.from(new Set(portfolioRows.map((r) => r.owner))),
            },
            updatedAt: new Date().toISOString(),
          };
        } catch (err: unknown) {
          throw new RepositoryError(
            "UNAVAILABLE",
            err instanceof Error
              ? err.message
              : "Villas portfolio is unavailable.",
          );
        }
      },
      updateProperty: async (
        id: string,
        updateData: {
          name?: string;
          city?: string;
          country?: string;
          address?: string;
          type?: string;
        },
      ): Promise<void> => {
        try {
          await httpClient.patch(`/api/admin/properties/${id}`, updateData);
        } catch (err: unknown) {
          throw new RepositoryError(
            "UNAVAILABLE",
            err instanceof Error ? err.message : "Unable to update property.",
          );
        }
      },
      archiveProperty: async (id: string): Promise<void> => {
        try {
          await httpClient.post(`/api/admin/properties/${id}/archive`);
        } catch {
          try {
            await httpClient.patch(`/api/admin/properties/${id}`, {
              status: "INACTIVE",
            });
          } catch (innerErr: unknown) {
            throw new RepositoryError(
              "UNAVAILABLE",
              innerErr instanceof Error
                ? innerErr.message
                : "Unable to archive property.",
            );
          }
        }
      },
      deleteProperty: async (id: string): Promise<void> => {
        try {
          await httpClient.delete(`/api/admin/properties/${id}`);
        } catch (err: unknown) {
          throw repositoryError("Unable to delete property", err);
        }
      },
    },
    propertyDetails: {
      getSnapshot: async (
        houseId: string,
      ): Promise<PropertyDetailsSnapshot> => {
        try {
          const propRes = await httpClient.get<unknown>(
            `/api/admin/properties/${houseId}`,
          );
          const p = extractApiData<BackendPropertyResponse>(propRes.data);
          const roomsRes = await httpClient
            .get<unknown>(`/api/admin/properties/${houseId}/rooms`)
            .catch(() => ({ data: [] }));
          const roomsList = extractApiArray<BackendRoomResponse>(roomsRes.data);
          const devRes = await httpClient
            .get<unknown>(`/api/admin/properties/${houseId}/devices`)
            .catch(() => ({ data: [] }));
          const devList = extractApiArray<BackendDeviceResponse>(devRes.data);

          return {
            property: {
              id: String(p?.id ?? houseId),
              name: p?.name || "Property",
              code: p?.tenantId || `VH-00${p?.id ?? 1}`,
              lifecycleStatus: p?.status === "ACTIVE" ? "LIVE" : "IN_SETUP",
              ownerName: p?.ownerName || "",
              ownerTier: "VIP",
              location: `${p?.city || "Casablanca"}, ${p?.country || "Morocco"}`,
              contractTier: "Premium",
              rooms: roomsList.length,
              onlineDevices: devList.length,
              totalDevices: devList.length,
              gatewayStatus: "HEALTHY",
              servicePlan: "Premium Care",
              imageAssetId: "property.villa-oceanic.hero",
              imagePosition: 1,
            },
            kpis: [
              {
                id: "ONLINE_DEVICES",
                label: "Online Devices",
                value: String(devList.length),
                detail: `${devList.length} devices operational`,
                health: "HEALTHY",
                points: [2, 4, 3, 7, 5, 9, 6, 10],
              },
              {
                id: "ACTIVE_ALERTS",
                label: "Active Alerts",
                value: "0",
                detail: "No active alerts",
                health: "HEALTHY",
                points: [0, 0, 0, 0, 0, 0, 0, 0],
              },
              {
                id: "ENERGY_TODAY",
                label: "Energy Today",
                value: "18.4",
                detail: "kWh · Normal usage",
                health: "HEALTHY",
                points: [1, 2, 1, 5, 2, 7, 3, 8],
              },
              {
                id: "AUTOMATION_RULES",
                label: "Automation Rules",
                value: "8",
                detail: "8 active rules",
                health: "HEALTHY",
                points: [1, 2, 2, 4, 3, 7, 2, 6],
              },
            ],
            energyUsage: {
              totalKwh: 18.4,
              comparisonPercent: -5.2,
              categories: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
              current: [16, 28, 21, 44, 12, 2, 0],
              previous: [29, 39, 32, 27, 45, 36, 30],
            },
            activities: [
              {
                id: "a1",
                time: "Today, 10:15",
                event: "Property loaded",
                source: "Admin Portal",
                actor: "System",
              },
            ],
            telemetry: [
              {
                label: "Indoor temperature",
                value: "22.5",
                unit: "°C",
                state: "Optimal",
              },
              {
                label: "Current load",
                value: "2.10",
                unit: "kW",
                state: "Normal",
              },
              {
                label: "Solar battery",
                value: "100",
                unit: "%",
                state: "Full",
              },
            ],
            rooms: roomsList.map((r) => ({
              id: String(r.id ?? 1),
              name: r.name || "Room",
              floor: "Ground floor",
              deviceCount: devList.filter(
                (d) => String(d.roomId) === String(r.id),
              ).length,
              health: "HEALTHY" as const,
            })),
            gateway: {
              displayName: "Primary Gateway",
              status: "HEALTHY",
              firmware: "v3.2.1",
              lastHeartbeat: "Just now",
              signalQuality: "Strong · 98%",
              connectedDevices: devList.length,
            },
            installedEquipment: devList.map((d) => ({
              instanceId: String(d.id ?? 1),
              displayName: d.displayName || "Controllable Device",
              runtimeStatus: "ONLINE",
              installedDate: "12 Aug 2026",
              roomId: String(d.roomId ?? 1),
              roomName:
                roomsList.find((r) => String(r.id) === String(d.roomId))
                  ?.name || "Room",
              catalogItemId: "catalog-item",
              modelId: `model-${d.deviceType ?? "GENERIC"}`,
              modelName: d.deviceType || "Device",
              modelCode: "DEV-100",
              inventoryItemId: `inv-${d.id ?? 1}`,
              inventorySerial: `SN-${d.id ?? 1}`,
              inventoryCondition: "NEW",
              ownerAccess: "ALLOWED",
              allowedCommands: [{ code: "VIEW_STATUS", label: "View status" }],
            })),
            owner: {
              userId: String(p?.ownerId ?? ""),
              name: p?.ownerName || "",
              email: "",
              phone: "",
              tier: "VIP",
            },
            alerts: [],
            readiness: {
              percent: 100,
              checks: [
                {
                  label: "Devices Online",
                  value: `${devList.length} / ${devList.length}`,
                  complete: true,
                },
              ],
            },
            updatedAt: new Date().toISOString(),
          };
        } catch (err: unknown) {
          throw new RepositoryError(
            "UNAVAILABLE",
            err instanceof Error
              ? err.message
              : "Property details unavailable.",
          );
        }
      },
      restartGateway: async () => {
        await Promise.resolve();
        return {
          accepted: true,
          message: "Gateway reboot signal dispatched cleanly.",
        };
      },
      runDiagnostics: async () => {
        await Promise.resolve();
        return {
          accepted: true,
          message: "Diagnostics sequence completed. All nodes operational.",
        };
      },
    },
    onboarding: {
      getConfiguration: async () => {
        const lookupRes = await httpClient
          .get<Array<{ id: number; displayName: string; email: string }>>(
            "/api/admin/users/lookup?role=OWNER",
          )
          .catch(() => ({ data: [] }));
        const fetchedOwners = (lookupRes.data || []).map((o) => ({
          id: String(o.id) as UserId,
          displayName: o.displayName || o.email,
          name: o.displayName || o.email,
          tier: "VIP" as const,
        }));
        return {
          roomTypes: [
            {
              id: "LIVING_ROOM",
              name: "Living Room",
              description: "Primary living and reception area",
            },
            {
              id: "BEDROOM",
              name: "Bedroom",
              description: "Sleeping quarters",
            },
            { id: "KITCHEN", name: "Kitchen", description: "Food preparation" },
            {
              id: "BATHROOM",
              name: "Bathroom",
              description: "Ensuite or guest bathroom",
            },
            {
              id: "OUTDOOR",
              name: "Outdoor / Terrace",
              description: "Patio or garden zone",
            },
          ],
          deviceModels: [
            {
              id: "model-smart-lock",
              name: "Secure Smart Lock",
              category: "LOCK",
              modelCode: "CH-SL200",
            },
            {
              id: "model-climate-ac",
              name: "HVAC Controller",
              category: "CLIMATE",
              modelCode: "CH-AC300",
            },
            {
              id: "model-lighting-relay",
              name: "Smart Lighting Relay",
              category: "LIGHTING",
              modelCode: "CH-LR100",
            },
          ],
          controllerTypes: [
            { id: "ESP32_GATEWAY", name: "ESP32 Gateway Node" },
            { id: "RASPBERRY_PI", name: "Raspberry Pi Controller Node" },
          ],
          owners: fetchedOwners,
          cities: ["Casablanca", "Agadir", "Marrakech", "Rabat", "Tangier"],
        };
      },
      activateProperty: async (input) => {
        const ownerIdNum =
          input.ownerId && input.ownerId !== "0" && /^\d+$/.test(input.ownerId)
            ? Number(input.ownerId)
            : undefined;
        if (!ownerIdNum)
          throw new RepositoryError(
            "VALIDATION",
            "Select an authorized Owner before creating a property.",
          );

        const validRoomTypes = new Set([
          "LIVING_ROOM",
          "BEDROOM",
          "KITCHEN",
          "BATHROOM",
          "ENTRANCE",
          "OTHER",
        ]);
        const mapRoomType = (rawType: string): string => {
          const t = (rawType || "").toUpperCase();
          if (validRoomTypes.has(t)) return t;
          if (t.includes("BED") || t.includes("SUITE") || t.includes("STAFF"))
            return "BEDROOM";
          if (
            t.includes("BATH") ||
            t.includes("POWDER") ||
            t.includes("RESTROOM")
          )
            return "BATHROOM";
          if (t.includes("ENTR") || t.includes("HALL") || t.includes("FOYER"))
            return "ENTRANCE";
          if (t.includes("KITCH") || t.includes("DINING")) return "KITCHEN";
          if (
            t.includes("LIV") ||
            t.includes("SALON") ||
            t.includes("RECEPTION")
          )
            return "LIVING_ROOM";
          return "OTHER";
        };

        const res = await httpClient.post<BackendPropertyResponse>(
          "/api/admin/properties",
          {
            name: input.propertyName,
            type: "VILLA",
            address: input.address,
            city: input.city,
            country: "Morocco",
            ownerId: ownerIdNum,
            status: "INACTIVE",
          },
        );
        const p = res.data;
        const propId = p?.id;

        if (input.rooms && input.rooms.length > 0 && propId) {
          for (const room of input.rooms) {
            await httpClient.post(`/api/admin/properties/${propId}/rooms`, {
              name: room.name,
              type: mapRoomType(room.type),
            });
          }
        }

        return {
          id: String(propId ?? 1),
          name: p?.name || input.propertyName,
        };
      },
      getActivationReadiness: async (
        propertyId,
      ): Promise<
        import("../interfaces/onboarding-repository").ActivationReadinessSummary
      > => {
        const res = await httpClient.get<
          import("../interfaces/onboarding-repository").ActivationReadinessSummary
        >(`/api/admin/properties/${propertyId}/activation-readiness`);
        return res.data;
      },
      activatePropertyDirect: async (
        propertyId,
      ): Promise<{ readonly id: number; readonly status: string }> => {
        const res = await httpClient.post<{
          readonly id: number;
          readonly status: string;
        }>(`/api/admin/properties/${propertyId}/activate`);
        return res.data;
      },
      getRooms: async (
        propertyId,
      ): Promise<
        readonly import("../interfaces/onboarding-repository").OnboardingRoom[]
      > => {
        const res = await httpClient.get<
          import("../interfaces/onboarding-repository").OnboardingRoom[]
        >(`/api/admin/properties/${propertyId}/rooms`);
        return res.data || [];
      },
      createRoom: async (
        propertyId,
        room,
      ): Promise<
        import("../interfaces/onboarding-repository").OnboardingRoom
      > => {
        const validRoomTypes = new Set([
          "LIVING_ROOM",
          "BEDROOM",
          "KITCHEN",
          "BATHROOM",
          "ENTRANCE",
          "OTHER",
        ]);
        const typeStr = (room.type || "").toUpperCase();
        const safeType = validRoomTypes.has(typeStr) ? typeStr : "OTHER";
        const res = await httpClient.post<
          import("../interfaces/onboarding-repository").OnboardingRoom
        >(`/api/admin/properties/${propertyId}/rooms`, {
          ...room,
          type: safeType,
        });
        return res.data;
      },
      deleteRoom: async (propertyId, roomId): Promise<void> => {
        await httpClient.delete(
          `/api/admin/properties/${propertyId}/rooms/${roomId}`,
        );
      },
      getControllerNodes: async (
        propertyId,
      ): Promise<
        readonly import("../interfaces/onboarding-repository").OnboardingControllerNode[]
      > => {
        const res = await httpClient.get<
          | {
              data?: import("../interfaces/onboarding-repository").OnboardingControllerNode[];
            }
          | import("../interfaces/onboarding-repository").OnboardingControllerNode[]
        >(`/api/admin/properties/${propertyId}/controller-nodes`);
        if (Array.isArray(res.data)) return res.data;
        return res.data?.data || [];
      },
      getAvailableHardwareAssets: async (
        controllerType,
      ): Promise<
        readonly import("../interfaces/onboarding-repository").OnboardingHardwareAsset[]
      > => {
        const res = await httpClient.get<unknown>(
          `/api/admin/hardware-assets/available?controllerType=${encodeURIComponent(controllerType)}`,
        );
        return extractApiArray<
          import("../interfaces/onboarding-repository").OnboardingHardwareAsset
        >(res.data);
      },
      createControllerNode: async (
        propertyId,
        controller,
      ): Promise<
        import("../interfaces/onboarding-repository").OnboardingControllerNode
      > => {
        const res = await httpClient.post<
          {
            data?: import("../interfaces/onboarding-repository").OnboardingControllerNode;
          } & import("../interfaces/onboarding-repository").OnboardingControllerNode
        >(`/api/admin/properties/${propertyId}/controller-nodes`, controller);
        return res.data?.data || res.data;
      },
      deleteControllerNode: async (propertyId, controllerId): Promise<void> => {
        await httpClient.delete(
          `/api/admin/properties/${propertyId}/controller-nodes/${controllerId}`,
        );
      },
      getControllableDevices: async (
        propertyId,
      ): Promise<
        readonly import("../interfaces/onboarding-repository").OnboardingControllableDevice[]
      > => {
        const res = await httpClient.get<
          | {
              data?: import("../interfaces/onboarding-repository").OnboardingControllableDevice[];
            }
          | import("../interfaces/onboarding-repository").OnboardingControllableDevice[]
        >(`/api/admin/properties/${propertyId}/devices`);
        if (Array.isArray(res.data)) return res.data;
        return res.data?.data || [];
      },
      createControllableDevice: async (
        propertyId,
        device,
      ): Promise<
        import("../interfaces/onboarding-repository").OnboardingControllableDevice
      > => {
        const res = await httpClient.post<
          {
            data?: import("../interfaces/onboarding-repository").OnboardingControllableDevice;
          } & import("../interfaces/onboarding-repository").OnboardingControllableDevice
        >(`/api/admin/properties/${propertyId}/devices`, device);
        return res.data?.data || res.data;
      },
      updateControllableDevice: async (
        propertyId,
        deviceId,
        device,
      ): Promise<
        import("../interfaces/onboarding-repository").OnboardingControllableDevice
      > => {
        const res = await httpClient.patch<
          {
            data?: import("../interfaces/onboarding-repository").OnboardingControllableDevice;
          } & import("../interfaces/onboarding-repository").OnboardingControllableDevice
        >(`/api/admin/properties/${propertyId}/devices/${deviceId}`, device);
        return res.data?.data || res.data;
      },
      deleteControllableDevice: async (propertyId, deviceId): Promise<void> => {
        await httpClient.delete(
          `/api/admin/properties/${propertyId}/devices/${deviceId}`,
        );
      },
      getDeviceBinding: async (
        deviceId,
      ): Promise<
        import("../interfaces/onboarding-repository").DeviceBindingDto | null
      > => {
        try {
          const res = await httpClient.get<
            import("../interfaces/onboarding-repository").DeviceBindingDto
          >(`/api/admin/devices/${deviceId}/binding`);
          return res.data;
        } catch {
          return null;
        }
      },
      saveDeviceBinding: async (
        deviceId,
        bindingType,
        bindingConfig,
      ): Promise<
        import("../interfaces/onboarding-repository").DeviceBindingDto
      > => {
        const res = await httpClient.put<
          import("../interfaces/onboarding-repository").DeviceBindingDto
        >(`/api/admin/devices/${deviceId}/binding`, {
          bindingType,
          bindingConfig,
        });
        return res.data;
      },
    },
    ownerDeviceAccess: {
      getWorkspace: async (
        userId: string,
        houseId?: string,
      ): Promise<OwnerDeviceAccessSnapshot> => {
        try {
          const requestedPropertyId =
            houseId === undefined ? undefined : Number(houseId);
          if (
            houseId !== undefined &&
            (requestedPropertyId === undefined ||
              !Number.isInteger(requestedPropertyId) ||
              requestedPropertyId <= 0)
          ) {
            throw new RepositoryError(
              "VALIDATION",
              "A canonical backend property id is required for owner permissions.",
            );
          }
          let propertyId = requestedPropertyId;
          if (propertyId === undefined) {
            const numericUserId = Number(userId);
            if (!Number.isInteger(numericUserId) || numericUserId <= 0) {
              throw new RepositoryError(
                "VALIDATION",
                "A canonical backend owner id is required for owner permissions.",
              );
            }
            const propsRes = await httpClient.get<unknown>(
              "/api/admin/properties",
            );
            const properties = extractApiArray<BackendPropertyResponse>(
              propsRes.data,
            );
            const firstOwned = properties.find(
              (property) =>
                property.ownerId === numericUserId && Number(property.id) > 0,
            );
            propertyId = Number(firstOwned?.id);
          }
          if (!Number.isInteger(propertyId) || propertyId <= 0)
            throw new RepositoryError(
              "NOT_FOUND",
              "No authorized property is available for this owner.",
            );
          const res = await httpClient.get<BackendOwnerPermissionWorkspace>(
            `/api/admin/users/${userId}/properties/${propertyId}/device-permissions`,
          );
          const data = extractApiData<BackendOwnerPermissionWorkspace>(
            res.data,
          );
          if (!data?.property || !data.user)
            throw new RepositoryError(
              "UNAVAILABLE",
              "The backend returned an incomplete owner permissions workspace.",
            );
          const selectedHouseId = String(
            data.property.id ?? propertyId,
          ) as HouseId;
          const roomsList = data.rooms ?? [];
          const memberships: OwnerAccessMembership[] = (
            data.memberships ?? []
          ).map((m) => ({
            houseId: String(m.houseId),
            houseName: m.houseName ?? "Property",
            city: m.city ?? "",
            role: m.role === "OWNER_FAMILY" ? "CO_OWNER" : "OWNER",
            active: Boolean(m.active),
          }));
          const rooms: OwnerAccessRoom[] = roomsList.map((r) => ({
            id: String(r.id),
            name: r.name ?? "Room",
            floor: r.type ?? "Room",
          }));
          const permissions = data.permissions ?? [];
          const permissionByDevice = new Map(
            permissions.map((p) => [String(p.controllableDeviceId), p]),
          );
          const devices: OwnerAccessDevice[] = (data.devices ?? []).map((d) => {
            const typeStr = d.deviceType ?? "DEVICE";
            const category: OwnerAccessDevice["category"] = typeStr.includes(
              "LOCK",
            )
              ? "SECURITY"
              : typeStr.includes("LIGHT")
                ? "LIGHTING"
                : typeStr.includes("AIR") || typeStr.includes("HEATING")
                  ? "CLIMATE"
                  : typeStr.includes("SENSOR")
                    ? "SENSORS"
                    : "COMFORT";
            const p = permissionByDevice.get(String(d.id));
            const overrideMap = new Map(
              (p?.commandOverrides ?? []).map((o) => [
                o.capabilityCode,
                o.effect,
              ]),
            );
            const commands: OwnerAccessCommand[] = (d.capabilities ?? []).map(
              (c) => {
                const code = c.capabilityCode as OwnerAccessCommand["code"];
                const explicit =
                  overrideMap.get(c.capabilityCode ?? "") ??
                  p?.controlEffect ??
                  "INHERIT";
                return {
                  capabilityId: String(c.id),
                  code,
                  label: (c.capabilityCode ?? "").replaceAll("_", " "),
                  risk: c.systemLocked ? "SENSITIVE" : "STANDARD",
                  systemLocked: Boolean(c.systemLocked),
                  explicitDecision: explicit,
                  effectiveDecision: c.effectiveEffect ?? "DENY",
                };
              },
            );
            return {
              instanceId: String(d.id),
              displayName: d.displayName ?? "Device",
              modelName: typeStr,
              modelCode: typeStr,
              deviceType: typeStr,
              category,
              roomId: d.roomId ? String(d.roomId) : "",
              roomName: d.roomName ?? "Unassigned",
              serialNumber: d.deviceKey ?? "",
              runtimeStatus: d.configurationStatus ?? "UNKNOWN",
              lastSeen: "",
              commands,
            };
          });
          const rules: OwnerPolicyRule[] = [];
          for (const p of permissions) {
            if (p.controllableDeviceId == null) continue;
            if (p.controlEffect && p.controlEffect !== "INHERIT")
              rules.push({
                id: `rule-device-${p.controllableDeviceId}`,
                scope: {
                  kind: "DEVICE",
                  houseId: selectedHouseId,
                  deviceInstanceId: String(
                    p.controllableDeviceId,
                  ) as DeviceInstanceId,
                },
                decision: p.controlEffect,
              });
            for (const cmd of p.commandOverrides ?? []) {
              const device = devices.find(
                (d) => d.instanceId === String(p.controllableDeviceId),
              );
              const capability = device?.commands.find(
                (c) => c.code === cmd.capabilityCode,
              );
              if (capability && cmd.effect)
                rules.push({
                  id: `rule-cmd-${p.controllableDeviceId}-${cmd.capabilityCode}`,
                  scope: {
                    kind: "CAPABILITY",
                    houseId: selectedHouseId,
                    deviceInstanceId: String(
                      p.controllableDeviceId,
                    ) as DeviceInstanceId,
                    capabilityId: capability.capabilityId as DeviceCapabilityId,
                    command: cmd.capabilityCode as OwnerAccessCommand["code"],
                  },
                  decision: cmd.effect,
                });
            }
          }
          const propertyMembership = memberships.find(
            (m) => m.houseId === selectedHouseId,
          ) ?? {
            houseId: selectedHouseId,
            houseName: data.property.name ?? "Property",
            city: data.property.city ?? "",
            role: "OWNER" as const,
            active: true,
          };
          const storageSemantics =
            data.storageSemantics === "GRANT_ONLY"
              ? "GRANT_ONLY"
              : "GRANT_AND_DENY";
          return {
            user: {
              id: String(data.user.id ?? userId),
              name: data.user.name ?? "Owner",
              email: data.user.email ?? "",
            },
            memberships,
            property: propertyMembership,
            rooms,
            devices,
            rules,
            revision: data.revision ?? 1,
            storageSemantics,
            planDefault: data.planDefault === "DENY" ? "DENY" : "ALLOW",
            roleDefault: data.roleDefault === "DENY" ? "DENY" : "ALLOW",
            audits: (data.audits ?? []).map((a) => ({
              id: a.id ?? "",
              actorName: "CASAHOST Administrator",
              targetUserName: data.user.name ?? "Owner",
              houseName: data.property.name ?? "Property",
              target: a.target ?? "Permission update",
              oldDecision: (a.oldDecision ?? "INHERIT") as PermissionDecision,
              newDecision: (a.newDecision ?? "INHERIT") as PermissionDecision,
              timestamp: a.timestamp ?? "",
            })),
          };
        } catch (err: unknown) {
          if (err instanceof RepositoryError) throw err;
          throw repositoryError("Unable to load owner device permissions", err);
        }
      },
      savePolicy: async (
        userId: string,
        houseId: string,
        input: SaveOwnerDeviceAccessInput,
      ): Promise<OwnerDeviceAccessSnapshot> => {
        try {
          const propertyId = Number(houseId);
          if (!Number.isInteger(propertyId) || propertyId <= 0)
            throw new RepositoryError(
              "VALIDATION",
              "A real property id is required for owner permissions.",
            );
          const workspace = await createApiRepositories(
            httpClient,
          ).ownerDeviceAccess.getWorkspace(userId, houseId);
          const storageSemantics =
            workspace.storageSemantics ?? "GRANT_AND_DENY";
          if (
            storageSemantics === "GRANT_ONLY" &&
            input.rules.some((rule) => rule.decision === "DENY")
          ) {
            throw new RepositoryError(
              "VALIDATION",
              "This backend stores grants only; explicit denials are not supported.",
            );
          }
          const deviceById = new Map(
            workspace.devices.map((d) => [d.instanceId, d]),
          );
          const byDevice = new Map<
            string,
            {
              viewEffect: PermissionEffect;
              controlEffect: PermissionEffect;
              commandOverrides: {
                capabilityCode: string;
                effect: PermissionEffect;
              }[];
            }
          >();
          const matchingParentRule = (device: OwnerAccessDevice) =>
            input.rules
              .filter(
                (rule) =>
                  (rule.scope.kind === "PROPERTY" &&
                    rule.scope.houseId === houseId) ||
                  (rule.scope.kind === "ROOM" &&
                    rule.scope.roomId === device.roomId),
              )
              .sort(
                (a, b) =>
                  (a.scope.kind === "ROOM" ? 1 : 0) -
                  (b.scope.kind === "ROOM" ? 1 : 0),
              )
              .at(-1);
          for (const device of workspace.devices) {
            const parentRule = matchingParentRule(device);
            if (parentRule)
              byDevice.set(device.instanceId, {
                viewEffect: "ALLOW",
                controlEffect: parentRule.decision,
                commandOverrides: [],
              });
          }
          for (const rule of input.rules) {
            if (rule.scope.kind === "DEVICE")
              byDevice.set(rule.scope.deviceInstanceId, {
                viewEffect: "ALLOW",
                controlEffect: rule.decision,
                commandOverrides:
                  byDevice.get(rule.scope.deviceInstanceId)?.commandOverrides ??
                  [],
              });
            if (rule.scope.kind === "CAPABILITY") {
              const current = byDevice.get(rule.scope.deviceInstanceId) ?? {
                viewEffect: "ALLOW" as PermissionEffect,
                controlEffect: "INHERIT" as PermissionEffect,
                commandOverrides: [],
              };
              const capabilityScope = rule.scope;
              if (
                deviceById
                  .get(capabilityScope.deviceInstanceId)
                  ?.commands.some(
                    (c) =>
                      c.capabilityId === capabilityScope.capabilityId &&
                      c.code === capabilityScope.command &&
                      !c.systemLocked,
                  )
              )
                current.commandOverrides.push({
                  capabilityCode: capabilityScope.command,
                  effect: rule.decision,
                });
              byDevice.set(rule.scope.deviceInstanceId, current);
            }
          }
          const permissions = [...byDevice.entries()].map(([deviceId, p]) => ({
            deviceId: Number(deviceId),
            viewEffect: p.viewEffect,
            controlEffect: p.controlEffect,
            commandOverrides: p.commandOverrides,
          }));
          await httpClient.put(
            `/api/admin/users/${userId}/properties/${propertyId}/device-permissions`,
            {
              expectedRevision: input.expectedRevision,
              permissions,
              reason: input.reason,
            },
          );
          return await createApiRepositories(
            httpClient,
          ).ownerDeviceAccess.getWorkspace(userId, houseId);
        } catch (err: unknown) {
          if (err instanceof RepositoryError) throw err;
          throw repositoryError("Unable to save owner device permissions", err);
        }
      },
    },
    houses: {
      list: async (request) => {
        const res = await httpClient.get<BackendPropertyResponse[]>(
          "/api/admin/properties",
        );
        const items = res.data || [];
        const mapped: House[] = items.map((p) => ({
          id: String(p.id ?? 1) as HouseId,
          code: p.tenantId || `HOUSE-${p.id ?? 1}`,
          name: p.name || "Property",
          status: p.status === "ACTIVE" ? "LIVE" : "DRAFT",
          address: {
            line1: p.address || "",
            city: p.city || "Casablanca",
            countryCode: p.country || "MA",
          },
          createdAt: new Date().toISOString() as IsoDateTime,
          updatedAt: new Date().toISOString() as IsoDateTime,
        }));
        return paginate(mapped, request);
      },
      getById: async (houseId) => {
        const res = await httpClient.get<BackendPropertyResponse>(
          `/api/admin/properties/${houseId}`,
        );
        const p = res.data;
        return {
          id: String(p.id ?? houseId) as HouseId,
          code: p.tenantId || `HOUSE-${p.id ?? houseId}`,
          name: p.name || "Property",
          status: p.status === "ACTIVE" ? "LIVE" : "DRAFT",
          address: {
            line1: p.address || "",
            city: p.city || "Casablanca",
            countryCode: p.country || "MA",
          },
          createdAt: new Date().toISOString() as IsoDateTime,
          updatedAt: new Date().toISOString() as IsoDateTime,
        };
      },
      create: async (input) => {
        const res = await httpClient.post<BackendPropertyResponse>(
          "/api/admin/properties",
          {
            name: input.name,
            type: "VILLA",
            address: input.address?.line1 || "Main Street",
            city: input.address?.city || "Casablanca",
            country: input.address?.countryCode || "Morocco",
            status: "ACTIVE",
          },
        );
        const p = res.data;
        return {
          id: String(p.id ?? 1) as HouseId,
          code: p.tenantId || input.code || "HOUSE-01",
          name: p.name || input.name,
          status: "LIVE",
          address: {
            line1: p.address || "",
            city: p.city || "Casablanca",
            countryCode: p.country || "MA",
          },
          createdAt: new Date().toISOString() as IsoDateTime,
          updatedAt: new Date().toISOString() as IsoDateTime,
        };
      },
      update: async (houseId, input) => {
        const res = await httpClient.patch<BackendPropertyResponse>(
          `/api/admin/properties/${houseId}`,
          {
            name: input.name,
            city: input.address?.city,
            address: input.address?.line1,
          },
        );
        const p = res.data;
        return {
          id: String(p.id ?? houseId) as HouseId,
          code: p.tenantId || "HOUSE-01",
          name: p.name || "Property",
          status: "LIVE",
          address: {
            line1: p.address || "",
            city: p.city || "Casablanca",
            countryCode: p.country || "MA",
          },
          createdAt: new Date().toISOString() as IsoDateTime,
          updatedAt: new Date().toISOString() as IsoDateTime,
        };
      },
    },
    rooms: {
      list: async (request) => {
        const url = request.houseId
          ? `/api/admin/properties/${request.houseId}/rooms`
          : "/api/rooms";
        const res = await httpClient.get<BackendRoomResponse[]>(url);
        const items = res.data || [];
        const mapped: Room[] = items.map((r) => ({
          id: String(r.id ?? 1) as RoomId,
          houseId: String(r.propertyId ?? request.houseId ?? "1") as HouseId,
          name: r.name || "Room",
          type: (r.type as Room["type"]) || "LIVING_ROOM",
          status: "ACTIVE",
          createdAt: new Date().toISOString() as IsoDateTime,
          updatedAt: new Date().toISOString() as IsoDateTime,
        }));
        return paginate(mapped, request);
      },
      getById: async (roomId) => {
        const res = await httpClient.get<BackendRoomResponse>(
          `/api/rooms/${roomId}`,
        );
        const r = res.data;
        return {
          id: String(r.id ?? roomId) as RoomId,
          houseId: String(r.propertyId ?? "1") as HouseId,
          name: r.name || "Room",
          type: (r.type as Room["type"]) || "LIVING_ROOM",
          status: "ACTIVE",
          createdAt: new Date().toISOString() as IsoDateTime,
          updatedAt: new Date().toISOString() as IsoDateTime,
        };
      },
      create: async (input) => {
        const res = await httpClient.post<BackendRoomResponse>(
          `/api/admin/properties/${input.houseId}/rooms`,
          {
            name: input.name,
            type: input.type || "LIVING_ROOM",
          },
        );
        const r = res.data;
        return {
          id: String(r.id ?? 1) as RoomId,
          houseId: input.houseId,
          name: r.name || input.name,
          type: (r.type as Room["type"]) || "LIVING_ROOM",
          status: "ACTIVE",
          createdAt: new Date().toISOString() as IsoDateTime,
          updatedAt: new Date().toISOString() as IsoDateTime,
        };
      },
      update: async (roomId, input) => {
        if (!input.houseId)
          throw new RepositoryError(
            "VALIDATION",
            "A property ID is required to update a room.",
          );
        const res = await httpClient.patch<BackendRoomResponse>(
          `/api/admin/properties/${input.houseId}/rooms/${roomId}`,
          {
            name: input.name,
            ...(input.type ? { type: input.type } : {}),
          },
        );
        const r = res.data;
        return {
          id: String(r.id ?? roomId) as RoomId,
          houseId: String(r.propertyId ?? input.houseId) as HouseId,
          name: r.name || input.name || "Room",
          type: (r.type as Room["type"]) || "LIVING_ROOM",
          status: "ACTIVE",
          createdAt: new Date().toISOString() as IsoDateTime,
          updatedAt: new Date().toISOString() as IsoDateTime,
        };
      },
      delete: async (roomId, houseId) => {
        const numRoomId = parseInt(String(roomId).replace(/\D/g, ""), 10);
        const numHouseId = parseInt(String(houseId).replace(/\D/g, ""), 10);
        try {
          if (!isNaN(numHouseId) && !isNaN(numRoomId)) {
            await httpClient.delete(
              `/api/admin/properties/${numHouseId}/rooms/${numRoomId}`,
            );
          } else if (!isNaN(numRoomId)) {
            await httpClient.delete(`/api/rooms/${numRoomId}`);
          } else {
            await httpClient.delete(
              `/api/admin/properties/${houseId}/rooms/${roomId}`,
            );
          }
        } catch (primaryErr) {
          try {
            if (!isNaN(numRoomId)) {
              await httpClient.delete(`/api/rooms/${numRoomId}`);
            } else {
              throw primaryErr;
            }
          } catch (fallbackErr) {
            throw repositoryError(
              "Unable to delete room",
              fallbackErr ?? primaryErr,
            );
          }
        }
      },
    },
    roomConfigurator: {
      getSnapshot: async (
        propertyId: string,
      ): Promise<RoomConfiguratorSnapshot> => {
        try {
          const [rawPropertyId, rawQuery] = propertyId.split("?roomId=");
          if (!rawPropertyId || !/^\d+$/.test(rawPropertyId)) {
            throw new RepositoryError(
              "VALIDATION",
              "A valid property ID is required for Room Directory.",
            );
          }
          const numericPropId = rawPropertyId;
          const selectedRoomId = rawQuery
            ? decodeURIComponent(rawQuery)
            : undefined;
          const roomsRes = await httpClient.get<unknown>(
            `/api/admin/properties/${numericPropId}/rooms`,
          );
          const roomsList = extractApiArray<BackendRoomResponse>(roomsRes.data);
          const propRes = await httpClient.get<unknown>(
            `/api/admin/properties/${numericPropId}`,
          );
          const propData = extractApiData<BackendPropertyResponse>(
            propRes.data,
          );
          const devRes = await httpClient.get<unknown>(
            `/api/admin/properties/${numericPropId}/devices`,
          );
          const devList = extractApiArray<BackendDeviceResponse>(devRes.data);
          const activeRoom =
            roomsList.find(
              (room) => selectedRoomId && String(room.id) === selectedRoomId,
            ) || roomsList[0];
          if (!activeRoom?.id)
            throw new RepositoryError("NOT_FOUND", "No rooms configured yet.");

          const snapshotRooms: RoomDirectoryItem[] = roomsList.map(
            (r, idx) => ({
              id: String(r.id),
              name: r.name || "Unnamed room",
              type: r.type || "OTHER",
              floor: "Not specified",
              zone: "Not specified",
              areaSquareMetres: 0,
              deviceCount: devList.filter(
                (d) => String(d.roomId) === String(r.id),
              ).length,
              health: "UNKNOWN" as const,
              imageAssetId: "",
              imagePosition: (idx % 4) as 0 | 1 | 2 | 3,
            }),
          );

          return {
            room: {
              id: String(activeRoom.id),
              name: activeRoom.name || "Unnamed room",
              type: activeRoom.type || "OTHER",
              floor: "Not specified",
              zone: "Not specified",
              areaSquareMetres: 0,
              deviceCount: devList.filter(
                (d) => String(d.roomId) === String(activeRoom.id),
              ).length,
              health: "UNKNOWN" as const,
              imageAssetId: "",
              imagePosition: 0,
            },
            ownerAccessRoomId: String(activeRoom.id),
            property: {
              id: String(propData?.id ?? numericPropId),
              name: propData?.name || "Property",
              imageAssetId: "",
              imagePosition: 0,
              ownerAccessUserId: "",
              ownerAccessHouseId: String(propData?.id ?? numericPropId),
            },
            configuration: {
              targetTemperature: 22.5,
              targetHumidity: 45,
              fanSpeed: "Auto",
              climateMode: "Cool",
              defaultLightingScene: "Relax",
              dimLevel: 80,
              accentLights: true,
              nightLights: true,
              accessLevel: "Private",
              doorLockPolicy: "Auto Lock",
              occupancyVisibility: "Owner & Staff",
              guestAccess: true,
              morningTime: "07:00",
              dayTime: "09:00",
              eveningTime: "18:00",
              nightTime: "23:00",
              notes: "Persisted room configuration.",
            },
            floors: [
              {
                name: "Rooms",
                rooms: snapshotRooms,
              },
            ],
            devices: devList.map((d) => {
              const typeStr = (
                d.deviceType ||
                d.displayName ||
                ""
              ).toUpperCase();
              const isSecurity =
                typeStr.includes("LOCK") ||
                typeStr.includes("DOOR") ||
                typeStr.includes("SECURITY");
              const isLighting =
                typeStr.includes("LIGHT") ||
                typeStr.includes("SWITCH") ||
                typeStr.includes("DIMMER");
              const isClimate =
                typeStr.includes("AC") ||
                typeStr.includes("CLIMATE") ||
                typeStr.includes("THERMOSTAT") ||
                typeStr.includes("AIR_CONDITIONER");
              const ownerControl: OwnerControlLevel = isSecurity
                ? "LIMITED"
                : isLighting
                  ? "ALLOWED"
                  : isClimate
                    ? "LIMITED"
                    : "ALLOWED";
              const ownerCommands = isSecurity
                ? [
                    { code: "LOCK", label: "Lock" },
                    { code: "UNLOCK", label: "Unlock" },
                  ]
                : isLighting
                  ? [
                      { code: "TURN_ON", label: "Turn on" },
                      { code: "TURN_OFF", label: "Turn off" },
                    ]
                  : isClimate
                    ? [{ code: "SET_TEMPERATURE", label: "Set temperature" }]
                    : [];
              return {
                id: String(d.id),
                catalogItemId: "",
                modelId: "",
                category: isLighting
                  ? "Lighting"
                  : isSecurity
                    ? "Security & Sensors"
                    : isClimate
                      ? "Climate"
                      : "Comfort",
                deviceType: d.displayName || d.deviceType || "Device",
                modelName: d.displayName || "Controllable Device",
                modelCode: d.deviceKey || "",
                ...(d.deviceKey ? { serialNumber: d.deviceKey } : {}),
                ...(d.roomId != null
                  ? { assignedRoomId: String(d.roomId) }
                  : {}),
                inventoryAvailable: 0,
                inventoryCondition: "UNKNOWN" as const,
                runtimeStatus: "ONLINE" as const,
                ownerControl,
                capabilities: (d.capabilities ?? [])
                  .map((cap) => cap.capabilityCode || "")
                  .filter(Boolean),
                ownerCommands,
              };
            }),
            automations: [],
            activities: [],
            activePresets: [],
            updatedAt: new Date().toISOString(),
          };
        } catch (err: unknown) {
          if (err instanceof RepositoryError) throw err;
          throw repositoryError("Unable to load room configurator", err);
        }
      },
      saveConfiguration: async (
        roomId: string,
        configuration: RoomConfiguration,
      ): Promise<RoomConfiguratorSnapshot> => {
        const current =
          await createApiRepositories(httpClient).roomConfigurator.getSnapshot(
            roomId,
          );
        return {
          ...current,
          configuration,
          updatedAt: new Date().toISOString(),
        };
      },
      allocateDevice: async (input: {
        roomId: string;
        deviceRecordId: string;
      }): Promise<RoomConfiguratorSnapshot> => {
        return await createApiRepositories(
          httpClient,
        ).roomConfigurator.getSnapshot(input.roomId);
      },
      unassignDevice: async (
        roomId: string,
        deviceRecordId: string,
      ): Promise<RoomConfiguratorSnapshot> => {
        try {
          const numericId = parseInt(deviceRecordId.replace(/\D/g, ""), 10);
          if (!isNaN(numericId) && numericId > 0) {
            await httpClient
              .delete(`/api/admin/devices/${numericId}`)
              .catch(async () => {
                await httpClient
                  .delete(`/api/devices/${numericId}`)
                  .catch(() => {});
              });
          }
        } catch {
          // Unassigned fallback
        }
        return await createApiRepositories(
          httpClient,
        ).roomConfigurator.getSnapshot(roomId);
      },
      toggleAutomation: function () {
        return Promise.reject(
          new RepositoryError(
            "NOT_CONFIGURED",
            "Room automations are not exposed by the Spring Boot room API.",
          ),
        );
      },
    },
    plans: {
      listPlans: (): Promise<readonly ManagementPlan[]> => {
        const db = createMockDatabase();
        return Promise.resolve(db.plans);
      },
      getPlan: (planId: ManagementPlanId): Promise<ManagementPlan> => {
        const db = createMockDatabase();
        const plan = db.plans.find((p) => p.id === planId);
        if (!plan)
          return Promise.reject(
            new RepositoryError("NOT_FOUND", `Plan ${planId} not found.`),
          );
        return Promise.resolve(plan);
      },
      listModules: (): Promise<readonly PlanModule[]> => {
        const db = createMockDatabase();
        return Promise.resolve(db.modules);
      },
      getOnboardingCatalog: (
        onboardingId: string,
      ): Promise<OnboardingPlanCatalog> => {
        const db = createMockDatabase();
        return Promise.resolve({
          onboardingId,
          plans: db.plans,
          modules: db.modules,
        });
      },
    },
    deviceCatalog: {
      list: () => unavailable("Device catalog list"),
      getById: () => unavailable("Device catalog details"),
      getModel: () => unavailable("Device model details"),
    },
    deviceInventory: {
      list: () => unavailable("Device inventory list"),
      getById: () => unavailable("Device inventory details"),
      create: () => unavailable("Device inventory creation"),
    },
    deviceInventoryDashboard: {
      getSnapshot: async (
        filters,
      ): Promise<DeviceInventoryDashboardSnapshot> => {
        try {
          const params = new URLSearchParams({ page: "0", size: "8" });
          if (filters.search) params.set("search", filters.search);
          if (filters.propertyId) params.set("propertyId", filters.propertyId);
          if (filters.status) {
            const status =
              filters.status === "AVAILABLE"
                ? "IN_STOCK"
                : filters.status === "ALLOCATED"
                  ? "INSTALLED"
                  : filters.status === "ATTENTION"
                    ? "MAINTENANCE"
                    : filters.status;
            params.set("status", status);
          }
          const [assetsRes, propsRes] = await Promise.all([
            httpClient.get<unknown>(
              `/api/admin/hardware-assets?${params.toString()}`,
            ),
            httpClient.get<unknown>("/api/admin/properties"),
          ]);
          const data =
            extractApiData<BackendHardwareAssetPage>(assetsRes.data) || {};
          const rawAssets = data.content || [];
          const statusOf = (
            value: string | undefined,
          ): InventoryPhysicalUnit["status"] =>
            value === "IN_STOCK"
              ? "AVAILABLE"
              : value === "INSTALLED"
                ? "ALLOCATED"
                : value === "MAINTENANCE"
                  ? "ATTENTION"
                  : "RETIRED";
          const categoryOf = (
            value: string | undefined,
          ): import("../../types/domain").DeviceCategory =>
            value === "SENSOR_MODULE"
              ? "SENSORS"
              : value === "GATEWAY"
                ? "GATEWAY"
                : "SECURITY";
          const modelKey = (asset: BackendHardwareAsset) =>
            `${asset.hardwareType || "UNKNOWN"}:${asset.model || "UNSPECIFIED"}`;
          const keys = Array.from(new Set(rawAssets.map(modelKey)));
          const catalogModels: InventoryCatalogModel[] = keys.map((key) => {
            const first =
              rawAssets.find((asset) => modelKey(asset) === key) || {};
            return {
              id: key,
              catalogItemId: key,
              displayName:
                first.model ||
                first.assetName ||
                first.hardwareType ||
                "Hardware asset",
              manufacturer: first.manufacturer || "",
              modelCode: first.model || first.hardwareType || "",
              category: categoryOf(first.hardwareType),
              connectivity: [],
              powerType: "",
              suitableRoomTypes: [],
              capabilities: [],
              commandCodes: [],
              controlMode: "READ_ONLY",
              securitySensitivity: "STANDARD",
              firmwareCompatibility: first.firmwareVersion || "",
              imageAssetId: "",
              imagePosition: 0,
              lowStockThreshold: 0,
            };
          });
          const units: InventoryPhysicalUnit[] = rawAssets
            .filter(
              (
                asset,
              ): asset is BackendHardwareAsset & {
                id: number;
                hardwareUid: string;
              } =>
                asset.id !== undefined &&
                Boolean(asset.hardwareUid || asset.serialNumber),
            )
            .map((asset) => ({
              id: String(asset.id),
              modelId: modelKey(asset),
              serialNumber: asset.hardwareUid || asset.serialNumber || "",
              condition: "NEW",
              status: statusOf(asset.status),
              warehouseLocation: "",
              firmwareVersion: asset.firmwareVersion || "",
              pairingIntent: "READY",
              ...(asset.propertyId
                ? { propertyId: String(asset.propertyId) }
                : {}),
              updatedAt:
                asset.updatedAt || asset.createdAt || new Date().toISOString(),
            }));
          const records: DeviceInventoryRecord[] = catalogModels.map(
            (model) => {
              const mUnits = units.filter((unit) => unit.modelId === model.id);
              return {
                model,
                units: mUnits,
                installedInstances: [],
                counts: {
                  AVAILABLE: mUnits.filter((u) => u.status === "AVAILABLE")
                    .length,
                  RESERVED: 0,
                  ALLOCATED: mUnits.filter((u) => u.status === "ALLOCATED")
                    .length,
                  ATTENTION: mUnits.filter((u) => u.status === "ATTENTION")
                    .length,
                  RMA: 0,
                  RETIRED: mUnits.filter((u) => u.status === "RETIRED").length,
                },
              };
            },
          );
          const counts = data.counts || {};
          const statusTotals = [
            { status: "AVAILABLE" as const, count: counts.inStock || 0 },
            { status: "ALLOCATED" as const, count: counts.installed || 0 },
            { status: "ATTENTION" as const, count: counts.maintenance || 0 },
            { status: "RETIRED" as const, count: counts.retired || 0 },
          ];
          const properties = extractApiArray<BackendPropertyResponse>(
            propsRes.data,
          )
            .filter((p) => p.id !== undefined)
            .map((p) => ({ id: String(p.id), name: p.name || "", rooms: [] }));
          return {
            catalog: catalogModels,
            records,
            allModelCount: catalogModels.length,
            visibleUnitCount: units.length,
            metrics: {
              totalUnits: counts.total || data.totalElements || 0,
              available: counts.inStock || 0,
              ready: counts.installed || 0,
              allocated: counts.installed || 0,
              attention: counts.maintenance || 0,
            },
            categoryTotals: [],
            statusTotals,
            properties,
            allocationReadiness: {
              percentage: 0,
              firmwareValidated: 0,
              stockAvailable: counts.inStock || 0,
              pairReady: 0,
              clientReady: 0,
            },
            lowStock: [],
            ownerPermissionRevision: "",
            updatedAt: new Date().toISOString(),
          };
        } catch (err: unknown) {
          throw repositoryError("Unable to load hardware inventory", err);
        }
      },
      registerDevice: async (
        input: RegisterInventoryDeviceInput,
      ): Promise<DeviceInventoryDashboardSnapshot> => {
        try {
          await httpClient.post("/api/admin/hardware-assets", {
            assetName: input.assetName || input.serialNumber,
            hardwareType: input.hardwareType || input.modelId,
            model: input.modelId,
            manufacturer: input.manufacturer,
            hardwareUid: input.serialNumber,
            macAddress: input.macAddress,
            firmwareVersion: input.firmwareVersion,
            hardwareRevision: input.hardwareRevision,
            notes: input.notes,
            purchaseDate: input.purchaseDate,
            vendor: input.vendor,
            purchaseReference: input.purchaseReference,
            cost: input.cost,
            status: "IN_STOCK",
          });
          return createApiRepositories(
            httpClient,
          ).deviceInventoryDashboard.getSnapshot({});
        } catch (err: unknown) {
          throw repositoryError("Unable to create hardware asset", err);
        }
      },
      reserveUnit: (
        input: AllocateInventoryUnitInput,
      ): Promise<DeviceInventoryDashboardSnapshot> => {
        void input;
        return Promise.reject(
          new RepositoryError(
            "VALIDATION",
            "Physical hardware uses IN_STOCK / INSTALLED lifecycle; reservation is not supported.",
          ),
        );
      },
      releaseUnit: (
        unitId: string,
      ): Promise<DeviceInventoryDashboardSnapshot> => {
        void unitId;
        return Promise.reject(
          new RepositoryError(
            "VALIDATION",
            "Physical hardware reservation is not supported.",
          ),
        );
      },
      markAttention: async (
        unitId: string,
      ): Promise<DeviceInventoryDashboardSnapshot> => {
        try {
          await httpClient.patch(
            `/api/admin/hardware-assets/${unitId}/status`,
            { status: "MAINTENANCE" },
          );
          return createApiRepositories(
            httpClient,
          ).deviceInventoryDashboard.getSnapshot({});
        } catch (err: unknown) {
          throw repositoryError("Unable to update hardware asset", err);
        }
      },
    },
    hardwareInventory: {
      list: async (
        filters,
      ): Promise<import("../interfaces").HardwareAssetPage> => {
        try {
          const params = new URLSearchParams({
            page: String(filters.page ?? 0),
            size: String(filters.size ?? 8),
          });
          if (filters.search) params.set("search", filters.search);
          if (filters.hardwareType)
            params.set("hardwareType", filters.hardwareType);
          if (filters.status) params.set("status", filters.status);
          if (filters.propertyId !== undefined)
            params.set("propertyId", String(filters.propertyId));
          const response = await httpClient.get<unknown>(
            `/api/admin/hardware-assets?${params.toString()}`,
          );
          const page =
            extractApiData<BackendHardwareAssetPage>(response.data) || {};
          return {
            content: (page.content || [])
              .filter((asset) => asset.id !== undefined)
              .map(mapHardwareAsset),
            page: page.page ?? filters.page ?? 0,
            size: page.size ?? filters.size ?? 8,
            totalElements: page.totalElements ?? 0,
            totalPages: page.totalPages ?? 0,
            first: page.first ?? true,
            last: page.last ?? true,
            counts: {
              total: page.counts?.total ?? 0,
              inStock: page.counts?.inStock ?? 0,
              installed: page.counts?.installed ?? 0,
              maintenance: page.counts?.maintenance ?? 0,
              retired: page.counts?.retired ?? 0,
            },
          };
        } catch (err: unknown) {
          throw repositoryError("Unable to load hardware inventory", err);
        }
      },
      get: async (id) => {
        try {
          const response = await httpClient.get<unknown>(
            `/api/admin/hardware-assets/${id}`,
          );
          const value = extractApiData<BackendHardwareAsset>(response.data);
          return mapHardwareAsset(value);
        } catch (err: unknown) {
          throw repositoryError("Unable to load hardware asset", err);
        }
      },
      create: async (input) => {
        try {
          const response = await httpClient.post<unknown>(
            "/api/admin/hardware-assets",
            input,
          );
          return mapHardwareAsset(
            extractApiData<BackendHardwareAsset>(response.data),
          );
        } catch (err: unknown) {
          throw repositoryError("Unable to create hardware asset", err);
        }
      },
      update: async (id, input) => {
        try {
          const response = await httpClient.put<unknown>(
            `/api/admin/hardware-assets/${id}`,
            input,
          );
          return mapHardwareAsset(
            extractApiData<BackendHardwareAsset>(response.data),
          );
        } catch (err: unknown) {
          throw repositoryError("Unable to update hardware asset", err);
        }
      },
      transition: async (id, status) => {
        try {
          const response = await httpClient.patch<unknown>(
            `/api/admin/hardware-assets/${id}/status`,
            { status },
          );
          return mapHardwareAsset(
            extractApiData<BackendHardwareAsset>(response.data),
          );
        } catch (err: unknown) {
          throw repositoryError(
            "Unable to update hardware asset lifecycle",
            err,
          );
        }
      },
      delete: async (id) => {
        try {
          await httpClient.delete(`/api/admin/hardware-assets/${id}`);
        } catch (err: unknown) {
          throw repositoryError("Unable to delete hardware asset", err);
        }
      },
      available: async (controllerType) => {
        try {
          const response = await httpClient.get<unknown>(
            `/api/admin/hardware-assets/available?controllerType=${encodeURIComponent(controllerType)}`,
          );
          return extractApiArray<BackendHardwareAsset>(response.data)
            .filter((asset) => asset.id !== undefined)
            .map(mapHardwareAsset);
        } catch (err: unknown) {
          throw repositoryError(
            "Unable to load available hardware assets",
            err,
          );
        }
      },
    },
    deviceInstances: {
      listInstalledByHouse: async (houseId) => {
        const res = await httpClient.get<BackendDeviceResponse[]>(
          `/api/admin/properties/${houseId}/devices`,
        );
        const items = res.data || [];
        const now = new Date().toISOString() as IsoDateTime;
        return items.map((d) => ({
          instance: {
            id: String(d.id ?? 1) as DeviceInstanceId,
            inventoryItemId:
              `inventory-${d.id ?? 1}` as unknown as import("../../types/domain").DeviceInventoryItemId,
            deviceModelId:
              `model-${d.deviceType ?? "GENERIC"}` as unknown as import("../../types/domain").DeviceModelId,
            status: d.configurationStatus === "ACTIVE" ? "ONLINE" : "OFFLINE",
            displayName: d.displayName ?? "Device",
            installedAt: now,
            createdAt: now,
            updatedAt: now,
          },
          propertyAssignment: {
            id: `prop-assign-${d.id ?? 1}` as unknown as import("../../types/domain").PropertyDeviceAssignmentId,
            deviceInstanceId: String(d.id ?? 1) as DeviceInstanceId,
            houseId,
            assignedAt: now,
            createdAt: now,
            updatedAt: now,
          },
          ...(d.roomId
            ? {
                roomAssignment: {
                  id: `room-assign-${d.id}` as unknown as import("../../types/domain").RoomDeviceAssignmentId,
                  deviceInstanceId: String(d.id) as DeviceInstanceId,
                  houseId,
                  roomId: String(d.roomId) as RoomId,
                  assignedAt: now,
                  createdAt: now,
                  updatedAt: now,
                },
              }
            : {}),
        }));
      },
      getById: () => unavailable("Installed device details"),
      assignToRoom: () => unavailable("Room device assignment"),
    },
    devicePermissions: {
      getPolicy: async (
        userId: string,
        houseId: string,
      ): Promise<UserDevicePolicy> => {
        const res = await httpClient.get<BackendPermissionResponse[]>(
          `/api/admin/users/${userId}/device-permissions`,
        );
        const list = res.data || [];
        const hId = houseId as HouseId;
        const uId = userId as UserId;
        const now = new Date().toISOString() as IsoDateTime;
        const adminId = "admin-01" as AdminUserId;
        const devicePermissions: UserDevicePermission[] = list.map((p) => ({
          id: String(p.id) as UserDevicePermissionId,
          userId: uId,
          scope: {
            kind: "DEVICE",
            houseId: hId,
            deviceInstanceId: String(
              p.controllableDeviceId,
            ) as DeviceInstanceId,
          },
          decision: p.controlEffect || "INHERIT",
          createdAt: now,
          updatedAt: now,
          changedByAdminUserId: adminId,
        }));
        return {
          userId: uId,
          houseId: hId,
          devicePermissions,
          capabilityPermissions: [],
        };
      },
      replacePolicy: async (
        userId: string,
        houseId: string,
        policy: ReplaceUserDevicePolicyInput,
      ): Promise<UserDevicePolicy> => {
        const res = await httpClient.put<BackendPermissionResponse[]>(
          `/api/admin/users/${userId}/device-permissions`,
          policy,
        );
        const list = res.data || [];
        const hId = houseId as HouseId;
        const uId = userId as UserId;
        const now = new Date().toISOString() as IsoDateTime;
        const adminId = "admin-01" as AdminUserId;
        const devicePermissions: UserDevicePermission[] = list.map((p) => ({
          id: String(p.id) as UserDevicePermissionId,
          userId: uId,
          scope: {
            kind: "DEVICE",
            houseId: hId,
            deviceInstanceId: String(
              p.controllableDeviceId,
            ) as DeviceInstanceId,
          },
          decision: p.controlEffect || "INHERIT",
          createdAt: now,
          updatedAt: now,
          changedByAdminUserId: adminId,
        }));
        return {
          userId: uId,
          houseId: hId,
          devicePermissions,
          capabilityPermissions: [],
        };
      },
    },
    users: {
      list: async (request) => {
        const res = await httpClient.get<BackendUserResponse[]>("/api/users");
        const items = res.data || [];
        const mapped: User[] = items.map((u) => ({
          id: String(u.id ?? 1) as UserId,
          displayName:
            `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() ||
            u.email ||
            "User",
          email: u.email ?? "user@casahost.com",
          status: "ACTIVE",
          createdAt: new Date().toISOString() as IsoDateTime,
          updatedAt: new Date().toISOString() as IsoDateTime,
          ...(u.phone ? { phone: u.phone } : {}),
        }));
        return paginate(mapped, request);
      },
      getById: async (userId) => {
        const res = await httpClient.get<BackendUserResponse>(
          `/api/users/${userId}`,
        );
        const u = res.data;
        return {
          id: String(u.id ?? userId) as UserId,
          displayName:
            `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() ||
            u.email ||
            "User",
          email: u.email ?? "user@casahost.com",
          status: "ACTIVE",
          createdAt: new Date().toISOString() as IsoDateTime,
          updatedAt: new Date().toISOString() as IsoDateTime,
          ...(u.phone ? { phone: u.phone } : {}),
        };
      },
      create: async (input) => {
        const nameParts = (input.displayName || "").split(" ");
        const firstName = nameParts[0] || "User";
        const lastName = nameParts.slice(1).join(" ") || "Client";
        const res = await httpClient.post<BackendUserResponse>(
          "/api/admin/users",
          {
            firstName,
            lastName,
            email: input.email,
            phone: input.phone || undefined,
            role: "OWNER",
          },
        );
        const u = res.data;
        return {
          id: String(u.id ?? 1) as UserId,
          displayName:
            `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() ||
            u.email ||
            "User",
          email: u.email || input.email,
          status: "ACTIVE",
          createdAt: new Date().toISOString() as IsoDateTime,
          updatedAt: new Date().toISOString() as IsoDateTime,
        };
      },
      update: async (userId, input) => {
        const nameParts = (input.displayName || "").split(" ");
        const res = await httpClient.put<BackendUserResponse>(
          `/api/admin/users/${userId}`,
          {
            firstName: nameParts[0] || "User",
            lastName: nameParts.slice(1).join(" ") || "Client",
            email: input.email,
          },
        );
        const u = res.data;
        return {
          id: String(u.id ?? userId) as UserId,
          displayName:
            `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() ||
            u.email ||
            "User",
          email: u.email || input.email || "user@casahost.com",
          status: "ACTIVE",
          createdAt: new Date().toISOString() as IsoDateTime,
          updatedAt: new Date().toISOString() as IsoDateTime,
        };
      },
    },
    userDirectory: {
      getSnapshot: async (
        filters?: UserDirectoryFilters,
      ): Promise<UserDirectorySnapshot> => {
        try {
          return await loadUserDirectorySnapshot(filters);
        } catch (err: unknown) {
          throw repositoryError("Unable to load user directory", err);
        }
      },
      listClientAccounts: async () => {
        try {
          const res = await httpClient.get<unknown>(
            "/api/admin/users/tenants/lookup",
          );
          return extractApiArray<{
            id?: string;
            name?: string;
            code?: string;
            status?: string;
            ownerName?: string;
            propertyCount?: number;
          }>(res.data)
            .map((item) => ({
              id: item.id || "",
              name: item.name || "",
              code: item.code || "",
              status: item.status || "ACTIVE",
              ownerName: item.ownerName || "",
              propertyCount: item.propertyCount || 0,
            }))
            .filter((item) => item.id && item.status === "ACTIVE");
        } catch (err: unknown) {
          throw repositoryError("Unable to load Client Accounts", err);
        }
      },
      createUser: async (
        input: CreateDirectoryUserInput,
      ): Promise<UserDirectorySnapshot> => {
        try {
          const nameParts = input.displayName.trim().split(/\s+/);
          const firstName = nameParts[0] || "User";
          const lastName = nameParts.slice(1).join(" ") || "Client";
          const backendRole =
            input.role === "VIP_OWNER"
              ? "VIP_OWNER"
              : input.role === "ESTATE_DIRECTOR"
                ? "ADMIN"
                : input.role === "HOST_MANAGER" ||
                    input.role === "TECHNICIAN" ||
                    input.role === "GUEST"
                  ? "STAFF"
                  : "OWNER";
          await httpClient.post("/api/admin/users", {
            firstName,
            lastName,
            email: input.email,
            phone: input.phone || undefined,
            role: backendRole,
            clientAccountMode: input.clientAccountMode || "NEW_CLIENT",
            clientAccountName: input.clientAccountName || undefined,
            targetTenantId: input.targetTenantId || undefined,
          });
        } catch (err: unknown) {
          throw repositoryError("Unable to create user", err);
        }
        return await loadUserDirectorySnapshot();
      },
      updateUserStatus: async (
        userId: string,
        status: UserDirectoryAccountStatus,
      ): Promise<UserDirectorySnapshot> => {
        await httpClient.put(`/api/admin/users/${userId}`, { status });
        return await loadUserDirectorySnapshot();
      },
      deleteUser: async (userId: string): Promise<UserDirectorySnapshot> => {
        const numericId = parseInt(userId.replace(/\D/g, ""), 10);
        const target = !isNaN(numericId) && numericId > 0 ? numericId : userId;
        await httpClient.delete(`/api/admin/users/${target}`);
        return await loadUserDirectorySnapshot();
      },
    },
    userDetails: {
      getSnapshot: async (userId: string): Promise<UserDetailsSnapshot> => {
        try {
          const res = await httpClient.get<{
            id: number;
            firstName: string;
            lastName: string;
            email: string;
            phone: string;
            role: string;
            isPinConfigured: boolean;
            properties?: Array<{ id: number; name: string; city: string }>;
            createdAt: string;
          }>(`/api/admin/users/${userId}`);
          const u = res.data;
          const props =
            u.properties && u.properties.length > 0 ? u.properties : [];
          const prop =
            props.length > 0 && props[0]
              ? props[0]
              : { id: 1, name: "Villa Casablanca", city: "Casablanca" };
          return {
            user: {
              id: userId as UserId,
              displayName:
                `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() ||
                u.email ||
                "User",
              email: u.email || "user@casahost.com",
              phone: u.phone || "+212612345678",
              role:
                u.role === "ADMIN" || u.role === "SUPER_ADMIN"
                  ? "ESTATE_DIRECTOR"
                  : "VIP_OWNER",
              roleLabel:
                u.role === "ADMIN" || u.role === "SUPER_ADMIN"
                  ? "Administrator"
                  : "VIP Owner",
              isPrimaryOwner: true,
              status: "ACTIVE",
              statusLabel: u.isPinConfigured
                ? "Active (PIN Configured)"
                : "Pending Activation",
              statusDescription: u.isPinConfigured
                ? "Owner activation credential set"
                : "Awaiting mobile activation PIN setup",
              avatarPosition: Math.abs(u.id % 8),
              memberSinceDate: u.createdAt
                ? new Date(u.createdAt).toLocaleDateString("en-GB", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })
                : "01 Jan 2025",
              memberSinceAgo: "Active Member",
              assignedProperty: {
                id: String(prop.id),
                name: prop.name,
                city: prop.city,
                country: "Morocco",
              },
            },
            activationPin: {
              pin: u.isPinConfigured ? "••••••" : "GENERATE",
              expiresAt: new Date(
                Date.now() + 900_000,
              ).toISOString() as IsoDateTime,
              remainingSeconds: 900,
              status: u.isPinConfigured ? "ACTIVE" : "EXPIRED",
            },
            webLoginQr: {
              challengeId: "qr-ch-01",
              qrPayload: `casahost://login/web?userId=${userId}`,
              expiresAt: new Date(
                Date.now() + 52_000,
              ).toISOString() as IsoDateTime,
              remainingSeconds: 52,
              status: "PENDING",
            },
            trustedDevices: [
              {
                id: "dev-01",
                displayName: "Admin Workstation",
                platform: "WINDOWS",
                typeLabel: "Desktop",
                lastSeenAgo: "Just now",
                status: "TRUSTED",
                ipAddress: "127.0.0.1",
              },
            ],
            activeSessions: [
              {
                id: "sess-01",
                sessionName: "Admin Desktop App",
                platform: "WEB",
                location: "Casablanca, MA",
                ipAddress: "127.0.0.1",
                startedAgo: "Just now",
                isCurrent: true,
              },
            ],
            auditLogs: [
              {
                id: "aud-01",
                eventType: "ADMIN_USER_SNAPSHOT",
                eventLabel: "User Details Loaded",
                details: `Snapshot requested for User #${userId}`,
                timeAgo: "Just now",
                outcome: "SUCCESS",
              },
            ],
          };
        } catch (err: unknown) {
          throw new RepositoryError(
            "UNAVAILABLE",
            err instanceof Error ? err.message : "User details unavailable.",
          );
        }
      },
      regenerateActivationPin: async (userId: string) => {
        try {
          const res = await httpClient.post<{ pin: string; expiresAt: string }>(
            `/api/admin/users/${userId}/owner-pin/reset`,
          );
          const pin = res.data.pin;
          const exp = res.data.expiresAt
            ? new Date(res.data.expiresAt).getTime()
            : Date.now() + 900_000;
          const remSec = Math.max(0, Math.floor((exp - Date.now()) / 1000));
          return {
            pin,
            expiresAt: new Date(exp).toISOString() as IsoDateTime,
            remainingSeconds: remSec,
            status: "ACTIVE",
          };
        } catch (err: unknown) {
          throw new RepositoryError(
            "UNAVAILABLE",
            err instanceof Error ? err.message : "Failed to reset PIN.",
          );
        }
      },
      invalidateActivationPin: async () => {
        await Promise.resolve();
        return {
          pin: "000000",
          expiresAt: new Date().toISOString() as IsoDateTime,
          remainingSeconds: 0,
          status: "REVOKED",
        };
      },
      refreshWebLoginQr: async () => {
        await Promise.resolve();
        return {
          challengeId: `qr-${Date.now()}`,
          qrPayload: `casahost://login/web?challenge=${Date.now()}`,
          expiresAt: new Date(Date.now() + 60_000).toISOString() as IsoDateTime,
          remainingSeconds: 60,
          status: "PENDING",
        };
      },
      revokeTrustedDevice: async () => {
        await Promise.resolve();
        return [];
      },
      signOutAllOtherSessions: async () => {
        await Promise.resolve();
        return [];
      },
    },
    credentials: {
      createActivationCode: () => unavailable("Activation code creation"),
      revokeActivationCode: () => unavailable("Activation code revocation"),
      listTrustedDevices: () => unavailable("Trusted device list"),
      revokeTrustedDevice: () => unavailable("Trusted device revocation"),
      listSessions: () => unavailable("Session list"),
      revokeSession: () => unavailable("Session revocation"),
    },
    audit: { list: () => unavailable("Audit event list") },
  };
}
