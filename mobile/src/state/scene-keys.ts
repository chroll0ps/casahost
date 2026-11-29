/** Property-scoped TanStack Query keys for the Scene domain. */
export const sceneKeys = {
  all: ['owner', 'scenes'] as const,
  byProperty: (propertyId: number) => ['owner', 'properties', propertyId, 'scenes'] as const,
  detail: (propertyId: number, sceneId: number) =>
    ['owner', 'properties', propertyId, 'scenes', sceneId] as const,
  execution: (propertyId: number, executionId: number) =>
    ['owner', 'properties', propertyId, 'scene-executions', executionId] as const,
  executionStatus: (propertyId: number, sceneId: number) =>
    ['owner', 'properties', propertyId, 'scenes', sceneId, 'execution-status'] as const,
  executions: (propertyId: number, sceneId?: number) =>
    ['owner', 'properties', propertyId, 'scene-executions', sceneId ?? 'all'] as const,
};
