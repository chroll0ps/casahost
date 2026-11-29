import { ROOM_TYPES, type RoomType } from '../types/domain';
import type { OnboardingDraft, RoomQuantities } from '../types/onboarding-draft';

export const ONBOARDING_ROOM_MAX_QUANTITY = 12;

export type OnboardingRoomDefinition = {
  readonly type: RoomType;
  readonly label: string;
  readonly capacityPerRoom: readonly [minimum: number, maximum: number];
};

export const ONBOARDING_ROOM_DEFINITIONS: readonly OnboardingRoomDefinition[] = [
  { type: 'MASTER_SUITE', label: 'Master Suite', capacityPerRoom: [7, 9] },
  { type: 'BEDROOM', label: 'Bedroom', capacityPerRoom: [4, 6] },
  { type: 'BATHROOM', label: 'Bathroom', capacityPerRoom: [2, 3] },
  { type: 'KITCHEN', label: 'Kitchen', capacityPerRoom: [5, 7] },
  { type: 'GRAND_SALON', label: 'Grand Salon', capacityPerRoom: [7, 10] },
  { type: 'DINING_ROOM', label: 'Dining Room', capacityPerRoom: [4, 6] },
  { type: 'OFFICE', label: 'Office', capacityPerRoom: [3, 5] },
  { type: 'POOL_TERRACE', label: 'Pool Terrace', capacityPerRoom: [5, 8] },
  { type: 'GARAGE', label: 'Garage', capacityPerRoom: [3, 5] },
  { type: 'GUEST_SUITE', label: 'Guest Suite', capacityPerRoom: [5, 7] },
  { type: 'ENTRANCE', label: 'Entrance', capacityPerRoom: [2, 4] },
  { type: 'GARDEN', label: 'Garden', capacityPerRoom: [3, 5] },
  { type: 'STAFF_ROOM', label: 'Staff Room', capacityPerRoom: [3, 5] },
  { type: 'OTHER', label: 'Other', capacityPerRoom: [1, 3] },
] as const;

export const EMPTY_ROOM_QUANTITIES = Object.fromEntries(
  ROOM_TYPES.map((type) => [type, 0]),
) as RoomQuantities;

export type OnboardingSummary = {
  readonly totalRooms: number;
  readonly capacityMinimum: number;
  readonly capacityMaximum: number;
  readonly recommendedPlan: 'Silver' | 'Gold' | 'Platinum' | 'Signature';
  readonly readinessScore: number;
  readonly checklist: readonly {
    readonly id: 'PROFILE' | 'ROOMS' | 'OWNER' | 'CONTRACT' | 'IMAGE';
    readonly label: string;
    readonly complete: boolean;
  }[];
};

export function calculateOnboardingSummary(draft: OnboardingDraft): OnboardingSummary {
  let totalRooms = 0;
  let capacityMinimum = 0;
  let capacityMaximum = 0;
  for (const definition of ONBOARDING_ROOM_DEFINITIONS) {
    const quantity = draft.roomQuantities[definition.type];
    totalRooms += quantity;
    capacityMinimum += quantity * definition.capacityPerRoom[0];
    capacityMaximum += quantity * definition.capacityPerRoom[1];
  }
  const profileComplete = Boolean(
    draft.property.propertyName.trim().length >= 3 &&
    draft.property.propertyCode.trim() &&
    draft.property.city &&
    draft.property.address.trim().length >= 8,
  );
  const checklist = [
    { id: 'PROFILE' as const, label: 'Profile information', complete: profileComplete },
    { id: 'ROOMS' as const, label: 'Rooms defined', complete: totalRooms > 0 },
    { id: 'OWNER' as const, label: 'Owner assigned', complete: Boolean(draft.property.ownerId) },
    { id: 'CONTRACT' as const, label: 'Contract date set', complete: Boolean(draft.property.contractStartDate) },
    { id: 'IMAGE' as const, label: 'Property image ready', complete: Boolean(draft.image) },
  ];
  return {
    totalRooms,
    capacityMinimum,
    capacityMaximum,
    recommendedPlan: capacityMaximum <= 20 ? 'Silver' : capacityMaximum <= 75 ? 'Gold' : capacityMaximum <= 200 ? 'Platinum' : 'Signature',
    readinessScore: checklist.filter((item) => item.complete).length * 20,
    checklist,
  };
}
