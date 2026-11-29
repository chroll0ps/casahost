import type { ManagementPlan, ManagementPlanId, PlanModule } from '../../types/domain';

export type OnboardingPlanCatalog = {
  readonly onboardingId: string;
  readonly plans: readonly ManagementPlan[];
  readonly modules: readonly PlanModule[];
};

export interface PlanRepository {
  listPlans(): Promise<readonly ManagementPlan[]>;
  getPlan(planId: ManagementPlanId): Promise<ManagementPlan>;
  listModules(): Promise<readonly PlanModule[]>;
  getOnboardingCatalog(onboardingId: string): Promise<OnboardingPlanCatalog>;
}
