import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { updateCacheForEvent } from './realtime-cache-updaters';
import { OwnerRealtimeEvent } from './realtime-events';

describe('recommendation realtime invalidation', () => {
  it('refreshes only the authorized property recommendation query', () => {
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const event: OwnerRealtimeEvent = {
      eventId: 'recommendation-event-1',
      type: 'RECOMMENDATION_CREATED',
      tenantId: 'tenant-1',
      propertyId: '42',
      occurredAt: new Date().toISOString(),
      payload: {},
    };
    updateCacheForEvent(event, queryClient, { tenantId: 'tenant-1', permissions: [] } as never);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['recommendations', 'property', '42'] });
  });
});
