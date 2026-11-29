export const recommendationKeys = {
  all: ['owner', 'recommendations'] as const,
  byProperty: (propertyId: number) => [...recommendationKeys.all, propertyId] as const,
};
