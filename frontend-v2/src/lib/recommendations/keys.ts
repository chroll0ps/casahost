export const recommendationKeys = {
  all: ['recommendations'] as const,
  list: (propertyId: string) => [...recommendationKeys.all, 'property', propertyId] as const,
  detail: (propertyId: string, recommendationId: string) => [...recommendationKeys.list(propertyId), recommendationId] as const,
};
