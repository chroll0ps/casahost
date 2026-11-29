import { describe, expect, it } from 'vitest';
import { createDemoOnboardingDraft } from '../stores/onboarding-draft-store';
import { createMockDatabase } from '../repositories/mock/mock-database';
import type { ManagementPlanId, PlanModuleId } from '../types/domain';
import {
  calculatePlanPricing, evaluateCapacity, evaluatePlanSelection, moduleUnavailableReason,
  recommendPlanTier, reconcileSelectedModules,
} from './plan-eligibility';

const database = createMockDatabase();
const plan = (id: string) => database.plans.find((item) => item.id === id)!;

describe('plan eligibility domain', () => {
  it('evaluates capacity fit, exceedance and unlimited tiers', () => {
    const draft = createDemoOnboardingDraft();
    expect(evaluateCapacity(draft, plan('plan-silver')).fits).toBe(false);
    expect(evaluateCapacity(draft, plan('plan-gold')).fits).toBe(false);
    expect(evaluateCapacity(draft, plan('plan-signature')).fits).toBe(true);
    expect(evaluateCapacity(draft, plan('plan-signature')).planMaximum).toBeNull();
    expect(recommendPlanTier(201)).toBe('SIGNATURE');
  });

  it('calculates enabled categories, room-derived recommendations and readable restrictions', () => {
    const result = evaluatePlanSelection(database.plans, database.modules, createDemoOnboardingDraft(), 'plan-gold' as ManagementPlanId, ['module-hvac', 'module-water'] as PlanModuleId[]);
    expect(result.enabledDeviceCategories).toEqual(expect.arrayContaining(['CLIMATE', 'SAFETY', 'SENSORS']));
    expect(result.moduleEligibility.find((item) => item.module.code === 'HVAC_SUPERVISION')?.recommended).toBe(true);
    const vip = database.modules.find((item) => item.code === 'VIP_GUEST_ACCESS')!;
    expect(moduleUnavailableReason(vip, 'SILVER')).toMatch(/Requires Platinum/);
  });

  it('reconciles invalid modules when a plan is downgraded', () => {
    expect(reconcileSelectedModules(database.modules, plan('plan-silver'), ['module-hvac', 'module-energy'] as PlanModuleId[])).toEqual(['module-energy']);
  });

  it('calculates subtotal, discount and custom Signature semantics', () => {
    const gold = calculatePlanPricing(plan('plan-gold'), database.modules, ['module-energy', 'module-hvac', 'module-security', 'module-water'] as PlanModuleId[]);
    expect(gold.subtotal).toBe(715);
    expect(gold.discount).toBe(71.5);
    expect(gold.total).toBe(643.5);
    expect(calculatePlanPricing(plan('plan-signature'), database.modules, []).custom).toBe(true);
  });
});
