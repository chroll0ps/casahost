import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { ruleExecutionKeys, updateCacheForEvent } from '../realtime-cache-updaters';
import type { OwnerAuthorizationContext } from '@/types/permissions';
import type { RuleExecution, RuleExecutionHistoryPage } from '@/types/rule';

const context = {
  tenantId: 'tenant-1', userId: 'owner-1', memberships: [], permissions: [],
} satisfies OwnerAuthorizationContext;

const execution: RuleExecution = {
  id: '12', ruleId: '7', ruleName: 'Warm home', propertyId: '4', propertyName: 'Villa',
  triggerType: 'TELEMETRY_THRESHOLD', triggeredAt: '2026-09-01T20:00:00Z',
  triggerSnapshot: { field: 'temperature', value: 31.8, operator: 'GTE', threshold: 29 },
  status: 'SUCCESS', sceneExecutionId: '45',
};

describe('RuleExecution realtime cache updates', () => {
  it('keeps a terminal status when an older in-flight event arrives', () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(ruleExecutionKeys.detail('12'), execution);
    const page: RuleExecutionHistoryPage = {
      content: [execution], totalElements: 1, totalPages: 1, size: 20, number: 0,
      first: true, last: true, numberOfElements: 1, empty: false,
    };
    queryClient.setQueryData(ruleExecutionKeys.history({ propertyId: '4' }), page);

    updateCacheForEvent({
      eventId: 'rule-12-old', type: 'RULE_EXECUTION_CHANGED', tenantId: 'tenant-1', propertyId: '4',
      occurredAt: '2026-09-01T20:00:01Z', payload: { ruleExecutionId: 12, ruleId: 7, status: 'TRIGGERED', updatedAt: '2026-09-01T19:59:59Z' },
    }, queryClient, context);

    expect(queryClient.getQueryData<RuleExecution>(ruleExecutionKeys.detail('12'))?.status).toBe('SUCCESS');
    expect(queryClient.getQueryData<RuleExecutionHistoryPage>(ruleExecutionKeys.history({ propertyId: '4' }))?.content[0].status).toBe('SUCCESS');
  });

  it('updates a matching execution and invalidates only rule history', () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(ruleExecutionKeys.detail('12'), { ...execution, status: 'TRIGGERED', updatedAt: '2026-09-01T20:00:01Z' });
    queryClient.setQueryData(ruleExecutionKeys.history({}), { ...({ content: [execution], totalElements: 1, totalPages: 1, size: 20, number: 0, first: true, last: true, numberOfElements: 1, empty: false } satisfies RuleExecutionHistoryPage) });

    updateCacheForEvent({
      eventId: 'rule-12-success', type: 'RULE_EXECUTION_CHANGED', tenantId: 'tenant-1', propertyId: '4',
      occurredAt: '2026-09-01T20:00:03Z', payload: { ruleExecutionId: 12, ruleId: 7, status: 'SUCCESS', sceneExecutionId: 45, updatedAt: '2026-09-01T20:00:03Z' },
    }, queryClient, context);

    expect(queryClient.getQueryData<RuleExecution>(ruleExecutionKeys.detail('12'))).toEqual(expect.objectContaining({ status: 'SUCCESS', sceneExecutionId: '45' }));
    expect(queryClient.getQueryState(ruleExecutionKeys.history({}))?.isInvalidated).toBe(true);
  });
});
