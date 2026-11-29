import { create } from 'zustand';

import { EMPTY_ROOM_QUANTITIES, ONBOARDING_ROOM_MAX_QUANTITY } from '../domain/onboarding-calculations';
import type { ManagementPlanId, PlanModuleId, RoomType } from '../types/domain';
import type { OnboardingDraft, OnboardingImageMetadata, OnboardingPlanSelection, OnboardingPropertyFields } from '../types/onboarding-draft';

const demoRooms = {
  ...EMPTY_ROOM_QUANTITIES,
  MASTER_SUITE: 1,
  BEDROOM: 3,
  BATHROOM: 4,
  KITCHEN: 1,
  GRAND_SALON: 2,
  DINING_ROOM: 1,
  OFFICE: 1,
  POOL_TERRACE: 1,
  GARAGE: 1,
  ENTRANCE: 1,
  GARDEN: 1,
};

export function createDemoOnboardingDraft(): OnboardingDraft {
  return {
    temporaryId: 'draft-property-setup',
    property: {
      propertyName: 'Villa Azure',
      propertyCode: 'VAZ-001',
      ownerId: 'user-karim-bennani',
      city: 'Tangier',
      address: 'Route de Malabata, Malabata, Tangier 90000, Morocco',
      contractStartDate: '2025-05-12',
    },
    image: { name: 'Villa Azure approved image', size: 0, type: 'image/png', source: 'DEFAULT_ASSET' },
    roomQuantities: demoRooms,
    planSelection: {
      selectedPlanId: 'plan-gold' as ManagementPlanId,
      selectedTier: 'GOLD',
      selectedModuleIds: ['module-energy', 'module-hvac', 'module-security', 'module-water', 'module-maintenance'] as PlanModuleId[],
      pricing: { subtotal: 764, discount: 76.4, total: 687.6, custom: false },
      updatedAt: '2026-08-12T12:00:00.000Z',
    },
    updatedAt: null,
  };
}

export function createEmptyOnboardingDraft(): OnboardingDraft {
  return {
    temporaryId: 'draft-property-setup',
    property: { propertyName: '', propertyCode: '', ownerId: '', city: '', address: '', contractStartDate: '' },
    image: null,
    roomQuantities: { ...EMPTY_ROOM_QUANTITIES },
    planSelection: null,
    updatedAt: null,
  };
}

type OnboardingDraftState = {
  readonly draft: OnboardingDraft;
  readonly setProperty: (property: OnboardingPropertyFields) => void;
  readonly setImage: (image: OnboardingImageMetadata | null) => void;
  readonly setRoomQuantity: (type: RoomType, quantity: number) => void;
  readonly markSaved: () => void;
  readonly setPlanSelection: (selection: OnboardingPlanSelection | null) => void;
  readonly clearDraft: () => void;
};

export const useOnboardingDraftStore = create<OnboardingDraftState>((set) => ({
  draft: createDemoOnboardingDraft(),
  setProperty: (property) => set((state) => ({ draft: { ...state.draft, property } })),
  setImage: (image) => set((state) => ({ draft: { ...state.draft, image } })),
  setRoomQuantity: (type, quantity) => set((state) => ({
    draft: {
      ...state.draft,
      roomQuantities: {
        ...state.draft.roomQuantities,
        [type]: Math.max(0, Math.min(ONBOARDING_ROOM_MAX_QUANTITY, Math.trunc(quantity))),
      },
    },
  })),
  markSaved: () => set((state) => ({ draft: { ...state.draft, updatedAt: new Date().toISOString() } })),
  setPlanSelection: (selection) => set((state) => ({ draft: { ...state.draft, planSelection: selection, updatedAt: new Date().toISOString() } })),
  clearDraft: () => set({ draft: createEmptyOnboardingDraft() }),
}));
