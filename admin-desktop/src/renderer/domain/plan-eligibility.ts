import type {
  DeviceCategory, ManagementPlan, ManagementPlanId, ManagementPlanTier, PlanModule,
  PlanModuleId, RoomType,
} from '../types/domain';
import type { OnboardingDraft } from '../types/onboarding-draft';
import { calculateOnboardingSummary } from './onboarding-calculations';

export type CapacityEvaluation = {
  readonly estimatedMinimum: number;
  readonly estimatedMaximum: number;
  readonly planMaximum: number | null;
  readonly fits: boolean;
  readonly recommendedTier: ManagementPlanTier;
};

export type ModuleEligibility = {
  readonly module: PlanModule;
  readonly eligible: boolean;
  readonly included: boolean;
  readonly selected: boolean;
  readonly recommended: boolean;
  readonly unavailableReason: string | null;
};

export type PlanPricing = {
  readonly basePrice: number | null;
  readonly moduleAddOnPrice: number;
  readonly subtotal: number | null;
  readonly discount: number | null;
  readonly total: number | null;
  readonly custom: boolean;
};

export type PlanEligibilityEvaluation = {
  readonly plans: readonly ManagementPlan[];
  readonly modules: readonly PlanModule[];
  readonly selectedPlan: ManagementPlan;
  readonly selectedModuleIds: readonly PlanModuleId[];
  readonly moduleEligibility: readonly ModuleEligibility[];
  readonly capacity: CapacityEvaluation;
  readonly enabledDeviceCategories: readonly DeviceCategory[];
  readonly pricing: PlanPricing;
  readonly reconciliationMessage: string | null;
};

const tierOrder: readonly ManagementPlanTier[] = ['SILVER', 'GOLD', 'PLATINUM', 'SIGNATURE'];

export function recommendPlanTier(maximumCapacity: number): ManagementPlanTier {
  if (maximumCapacity <= 20) return 'SILVER';
  if (maximumCapacity <= 75) return 'GOLD';
  if (maximumCapacity <= 200) return 'PLATINUM';
  return 'SIGNATURE';
}

export function evaluateCapacity(draft: OnboardingDraft, plan: ManagementPlan): CapacityEvaluation {
  const summary = calculateOnboardingSummary(draft);
  const maximum = plan.maximumDeviceInstances ?? null;
  return {
    estimatedMinimum: summary.capacityMinimum,
    estimatedMaximum: summary.capacityMaximum,
    planMaximum: maximum,
    fits: maximum === null || summary.capacityMaximum <= maximum,
    recommendedTier: recommendPlanTier(summary.capacityMaximum),
  };
}

function isRoomRecommendation(module: PlanModule, draft: OnboardingDraft) {
  return module.recommendedForRoomTypes.some((type: RoomType) => draft.roomQuantities[type] > 0);
}

export function moduleUnavailableReason(module: PlanModule, tier: ManagementPlanTier): string | null {
  if (module.eligibleTiers.includes(tier)) return null;
  const upgradeTier = tierOrder.find((candidate) => module.eligibleTiers.includes(candidate));
  return upgradeTier
    ? `Requires ${upgradeTier[0]}${upgradeTier.slice(1).toLowerCase()} plan or higher.`
    : 'Not available for this contract.';
}

export function reconcileSelectedModules(
  modules: readonly PlanModule[],
  plan: ManagementPlan,
  requestedIds: readonly PlanModuleId[],
): readonly PlanModuleId[] {
  const allowed = new Set(modules.filter((module) => module.eligibleTiers.includes(plan.tier)).map((module) => module.id));
  const included = new Set(plan.includedModuleIds);
  return [...new Set(requestedIds)].filter((id) => allowed.has(id) && !included.has(id));
}

export function calculatePlanPricing(
  plan: ManagementPlan,
  modules: readonly PlanModule[],
  selectedModuleIds: readonly PlanModuleId[],
): PlanPricing {
  if (plan.monthlyBasePrice === null) {
    return { basePrice: null, moduleAddOnPrice: 0, subtotal: null, discount: null, total: null, custom: true };
  }
  const selected = new Set(selectedModuleIds);
  const moduleAddOnPrice = modules.reduce((sum, module) => sum + (selected.has(module.id) ? module.monthlyPrice : 0), 0);
  const subtotal = plan.monthlyBasePrice + moduleAddOnPrice;
  const qualifies = Boolean(plan.discountRule && selected.size >= plan.discountRule.moduleCountThreshold);
  const discount = qualifies && plan.discountRule ? Math.round(subtotal * plan.discountRule.percentage) / 100 : 0;
  return { basePrice: plan.monthlyBasePrice, moduleAddOnPrice, subtotal, discount, total: subtotal - discount, custom: false };
}

export function evaluatePlanSelection(
  plans: readonly ManagementPlan[],
  modules: readonly PlanModule[],
  draft: OnboardingDraft,
  requestedPlanId?: ManagementPlanId | null,
  requestedModuleIds: readonly PlanModuleId[] = [],
): PlanEligibilityEvaluation {
  if (plans.length === 0) throw new Error('No management plans are available.');
  const capacityMaximum = calculateOnboardingSummary(draft).capacityMaximum;
  const recommendedTier = recommendPlanTier(capacityMaximum);
  const selectedPlan = plans.find((plan) => plan.id === requestedPlanId)
    ?? plans.find((plan) => plan.tier === recommendedTier)
    ?? plans[0]!;
  const selectedModuleIds = reconcileSelectedModules(modules, selectedPlan, requestedModuleIds);
  const requestedCount = new Set(requestedModuleIds).size;
  const removedCount = requestedCount - selectedModuleIds.length;
  const includedIds = new Set(selectedPlan.includedModuleIds);
  const selectedIds = new Set(selectedModuleIds);
  const moduleEligibility = modules.map((module): ModuleEligibility => {
    const unavailableReason = moduleUnavailableReason(module, selectedPlan.tier);
    return {
      module,
      eligible: unavailableReason === null,
      included: includedIds.has(module.id) || module.includedInTiers.includes(selectedPlan.tier),
      selected: selectedIds.has(module.id) || includedIds.has(module.id),
      recommended: isRoomRecommendation(module, draft),
      unavailableReason,
    };
  });
  const enabledDeviceCategories = [...new Set(
    moduleEligibility.filter((item) => item.selected).flatMap((item) => item.module.enabledDeviceCategories),
  )];
  return {
    plans,
    modules,
    selectedPlan,
    selectedModuleIds,
    moduleEligibility,
    capacity: evaluateCapacity(draft, selectedPlan),
    enabledDeviceCategories,
    pricing: calculatePlanPricing(selectedPlan, modules, selectedModuleIds),
    reconciliationMessage: removedCount > 0
      ? `${removedCount} unavailable module${removedCount === 1 ? '' : 's'} removed for ${selectedPlan.name}.`
      : null,
  };
}
