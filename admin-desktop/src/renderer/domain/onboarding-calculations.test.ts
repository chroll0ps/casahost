import { calculateOnboardingSummary, EMPTY_ROOM_QUANTITIES, ONBOARDING_ROOM_DEFINITIONS } from './onboarding-calculations';
import { createEmptyOnboardingDraft } from '../stores/onboarding-draft-store';

describe('property onboarding calculations', () => {
  it('covers every domain room type and calculates totals, capacity, plan and readiness', () => {
    expect(ONBOARDING_ROOM_DEFINITIONS).toHaveLength(14);
    const draft = createEmptyOnboardingDraft();
    const summary = calculateOnboardingSummary({
      ...draft,
      property: { propertyName: 'Villa Test', propertyCode: 'VT-001', ownerId: 'owner-1', city: 'Tangier', address: 'A complete address', contractStartDate: '2026-08-13' },
      image: { name: 'villa.png', size: 100, type: 'image/png', source: 'USER_FILE' },
      roomQuantities: { ...EMPTY_ROOM_QUANTITIES, MASTER_SUITE: 2, BEDROOM: 3 },
    });
    expect(summary).toMatchObject({ totalRooms: 5, capacityMinimum: 26, capacityMaximum: 36, recommendedPlan: 'Gold', readinessScore: 100 });
  });

  it('uses the same capacity bands as the commercial plan catalog', () => {
    const draft = createEmptyOnboardingDraft();
    expect(calculateOnboardingSummary({ ...draft, roomQuantities: { ...EMPTY_ROOM_QUANTITIES, GRAND_SALON: 10 } }).recommendedPlan).toBe('Platinum');
    expect(calculateOnboardingSummary({ ...draft, roomQuantities: { ...EMPTY_ROOM_QUANTITIES, GRAND_SALON: 12, MASTER_SUITE: 12 } }).recommendedPlan).toBe('Signature');
  });
});
