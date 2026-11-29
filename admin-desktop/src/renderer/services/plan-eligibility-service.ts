import { evaluatePlanSelection } from '../domain/plan-eligibility';
import type { PlanRepository } from '../repositories/interfaces';
import type { ManagementPlanId, PlanModuleId } from '../types/domain';
import type { OnboardingDraft } from '../types/onboarding-draft';

export class PlanEligibilityService {
  constructor(private readonly repository: PlanRepository) {}

  readonly getEvaluation = async (
    onboardingId: string,
    draft: OnboardingDraft,
    selectedPlanId?: ManagementPlanId | null,
    selectedModuleIds: readonly PlanModuleId[] = [],
  ) => {
    const catalog = await this.repository.getOnboardingCatalog(onboardingId);
    return evaluatePlanSelection(catalog.plans, catalog.modules, draft, selectedPlanId, selectedModuleIds);
  };
}
