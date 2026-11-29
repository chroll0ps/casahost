import type { ManagementPlanId, ManagementPlanTier, PlanModuleId, RoomType } from './domain';

export type OnboardingImageMetadata = {
  readonly name: string;
  readonly size: number;
  readonly type: string;
  readonly source: 'DEFAULT_ASSET' | 'USER_FILE';
};

export type OnboardingPropertyFields = {
  readonly propertyName: string;
  readonly propertyCode: string;
  readonly ownerId: string;
  readonly city: string;
  readonly address: string;
  readonly contractStartDate: string;
};

export type RoomQuantities = Record<RoomType, number>;

export type OnboardingPlanSelection = {
  readonly selectedPlanId: ManagementPlanId;
  readonly selectedTier: ManagementPlanTier;
  readonly selectedModuleIds: readonly PlanModuleId[];
  readonly pricing: {
    readonly subtotal: number | null;
    readonly discount: number | null;
    readonly total: number | null;
    readonly custom: boolean;
  };
  readonly updatedAt: string;
};

export type OnboardingDraft = {
  readonly temporaryId: 'draft-property-setup';
  readonly property: OnboardingPropertyFields;
  readonly image: OnboardingImageMetadata | null;
  readonly roomQuantities: RoomQuantities;
  readonly planSelection: OnboardingPlanSelection | null;
  readonly updatedAt: string | null;
};
