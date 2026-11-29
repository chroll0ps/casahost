/** Property/category-scoped keys for the canonical Owner Activity API. */
export const activityKeys = {
  all: ['owner', 'activity'] as const,
  property: (propertyId: number) => ['owner', 'activity', 'property', propertyId] as const,
  feed: (propertyId: number, category: string = 'ALL') =>
    ['owner', 'activity', 'property', propertyId, 'feed', category] as const,
  detail: (propertyId: number, activityKey: string) =>
    ['owner', 'activity', 'property', propertyId, 'detail', activityKey] as const,
};
