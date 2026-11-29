/** Property-scoped query keys for the Owner Schedule directory. */
export const scheduleKeys = {
  all: ['owner', 'schedules'] as const,
  byProperty: (propertyId: number) => ['owner', 'properties', propertyId, 'schedules'] as const,
  detail: (propertyId: number, scheduleId: number) =>
    ['owner', 'properties', propertyId, 'schedules', scheduleId] as const,
  runs: (propertyId: number, scheduleId?: number) =>
    ['owner', 'properties', propertyId, 'schedule-runs', scheduleId ?? 'all'] as const,
};
