/** Property-scoped query keys for the Owner Automation directory. */
export const automationKeys = {
  all: ['owner', 'automations'] as const,
  byProperty: (propertyId: number) => ['owner', 'properties', propertyId, 'automations'] as const,
  detail: (propertyId: number, automationId: number) =>
    ['owner', 'properties', propertyId, 'automations', automationId] as const,
  executions: (propertyId: number, automationId?: number) =>
    ['owner', 'properties', propertyId, 'automation-executions', automationId ?? 'all'] as const,
};
