import type {
  ContractId,
  EntityTimestamps,
  HouseId,
  IsoDate,
  ManagementPlanId,
  PlanModuleId,
} from './shared';
import type { DeviceCategory } from './devices';
import type { RoomType } from './property';

export type ManagementPlanTier = 'SILVER' | 'GOLD' | 'PLATINUM' | 'SIGNATURE';

export type PlanModuleCode =
  | 'ENERGY_MONITORING'
  | 'HVAC_SUPERVISION'
  | 'SMART_SECURITY'
  | 'VIP_GUEST_ACCESS'
  | 'WATER_LEAK_DETECTION'
  | 'PMS_SYNC'
  | 'PREVENTIVE_MAINTENANCE';

export type PlanModule = {
  readonly id: PlanModuleId;
  readonly code: PlanModuleCode;
  readonly name: string;
  readonly description: string;
  readonly monthlyPrice: number;
  readonly eligibleTiers: readonly ManagementPlanTier[];
  readonly includedInTiers: readonly ManagementPlanTier[];
  readonly enabledDeviceCategories: readonly DeviceCategory[];
  readonly requiredDeviceCategories: readonly DeviceCategory[];
  readonly recommendedDeviceCategories: readonly DeviceCategory[];
  readonly recommendedForRoomTypes: readonly RoomType[];
  readonly prerequisites: readonly string[];
};

export type PlanDiscountRule = {
  readonly moduleCountThreshold: number;
  readonly percentage: number;
};

export type PlanDeploymentNotes = {
  readonly setupTime: string;
  readonly contractTerm: string;
  readonly payment: string;
  readonly cancellation: string;
};

export type ManagementPlan = {
  readonly id: ManagementPlanId;
  readonly tier: ManagementPlanTier;
  readonly name: string;
  readonly positioningLine: string;
  readonly monthlyBasePrice: number | null;
  readonly maximumDeviceInstances?: number;
  readonly includedModuleIds: readonly PlanModuleId[];
  readonly analyticsLevel: string;
  readonly securityLevel: string;
  readonly supportLevel: string;
  readonly maintenanceLevel: string;
  readonly ownerControlCapabilities: readonly string[];
  readonly discountRule?: PlanDiscountRule;
  readonly deploymentNotes: PlanDeploymentNotes;
};

export type ContractStatus = 'DRAFT' | 'ACTIVE' | 'EXPIRED' | 'TERMINATED';

export type Contract = EntityTimestamps & {
  readonly id: ContractId;
  readonly houseId: HouseId;
  readonly managementPlanId: ManagementPlanId;
  readonly selectedModuleIds: readonly PlanModuleId[];
  readonly status: ContractStatus;
  readonly startsOn: IsoDate;
  readonly endsOn?: IsoDate;
};
