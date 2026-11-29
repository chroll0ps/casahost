import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { MockRealtimeClient } from '@/lib/realtime/MockRealtimeClient';
import type { RealtimeClient } from '@/lib/realtime/RealtimeClient';
import { sceneExecutionKeys } from '@/lib/realtime/realtime-cache-updaters';
import { RealtimeProvider } from './RealtimeProvider';

const realtimeMocks = vi.hoisted(() => ({
  createRealtimeClient: vi.fn(),
  authContext: { tenantId: 'tenant-1' },
}));

vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ context: realtimeMocks.authContext }),
}));

vi.mock('@/lib/realtime/realtime-config', () => ({
  createRealtimeClient: realtimeMocks.createRealtimeClient,
}));

describe('Owner realtime reconnect recovery', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('recovers an active scene history snapshot once per reconnect and not per event', async () => {
    vi.useFakeTimers();
    const client = new MockRealtimeClient();
    realtimeMocks.createRealtimeClient.mockReturnValue(client as RealtimeClient);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const key = sceneExecutionKeys.history({ propertyId: '77', page: 0, limit: 5 });
    const page = {
      content: [], totalElements: 0, totalPages: 0, size: 5, number: 0,
      first: true, last: true, numberOfElements: 0, empty: true,
    };
    queryClient.setQueryData(key, page);
    const listRequest = vi.fn(async () => page);
    const observer = new QueryObserver(queryClient, { queryKey: key, queryFn: listRequest, staleTime: Infinity });
    const unsubscribe = observer.subscribe(() => undefined);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const rendered = render(
      <QueryClientProvider client={queryClient}>
        <RealtimeProvider><div>Owner</div></RealtimeProvider>
      </QueryClientProvider>,
    );

    await act(async () => {
      vi.advanceTimersByTime(500);
      await Promise.resolve();
    });
    const initialSnapshotRequests = listRequest.mock.calls.length;

    client.simulateDropConnection();
    await act(async () => {
      vi.advanceTimersByTime(3_000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(invalidate.mock.calls.filter(([input]) =>
      JSON.stringify(input) === JSON.stringify({ queryKey: sceneExecutionKeys.all, refetchType: 'active' })
    )).toHaveLength(1);
    expect(listRequest).toHaveBeenCalledTimes(initialSnapshotRequests + 1);

    rendered.unmount();
    unsubscribe();
    queryClient.clear();
  });
});
