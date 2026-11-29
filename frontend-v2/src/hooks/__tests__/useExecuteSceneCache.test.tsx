import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { services } from '@/lib/services';
import { cacheSubmittedSceneExecution, sceneExecutionKeys } from '@/lib/realtime/realtime-cache-updaters';
import { clearRouterState, routeRealtimeEvent } from '@/lib/realtime/realtime-event-router';
import { useExecuteScene } from '../useScenes';
import type { SceneExecution, SceneExecutionHistoryPage } from '@/types/scene-execution';
import type { OwnerAuthorizationContext } from '@/types/permissions';

const execution: SceneExecution = {
  executionId: '160',
  sceneId: '31',
  sceneName: 'Evening',
  propertyId: '77',
  requestedByUserId: '4',
  status: 'PENDING',
  totalActions: 1,
  completedActions: 0,
  failedActions: 0,
  startedAt: null,
  completedAt: null,
  actions: [{
    executionActionId: '201',
    deviceId: '12',
    deviceKey: 'light-12',
    deviceDisplayName: 'Hall Light',
    capabilityCode: 'TURN_ON',
    parameters: {},
    executionOrder: 1,
    status: 'PENDING',
    requestId: null,
  }],
};

function historyRow(executionId: string): SceneExecutionHistoryPage['content'][number] {
  return {
    executionId,
    sceneId: '31',
    sceneName: 'Evening',
    propertyId: '77',
    status: 'SUCCESS',
    totalActions: 1,
    completedActions: 1,
    failedActions: 0,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  clearRouterState();
});

describe('useExecuteScene history cache reconciliation', () => {
  it('inserts the POST snapshot once, shifts cached pages, then reconciles SSE without a history GET', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const pageZeroKey = sceneExecutionKeys.history({ propertyId: '77', sceneId: '31', page: 0, limit: 2 });
    const pageOneKey = sceneExecutionKeys.history({ propertyId: '77', sceneId: '31', page: 1, limit: 2 });
    const successOnlyKey = sceneExecutionKeys.history({ propertyId: '77', sceneId: '31', status: 'SUCCESS', page: 0, limit: 2 });
    queryClient.setQueryData<SceneExecutionHistoryPage>(pageZeroKey, {
      content: [historyRow('159'), historyRow('158')],
      totalElements: 4, totalPages: 2, size: 2, number: 0, first: true, last: false,
      numberOfElements: 2, empty: false,
    });
    queryClient.setQueryData<SceneExecutionHistoryPage>(pageOneKey, {
      content: [historyRow('157'), historyRow('156')],
      totalElements: 4, totalPages: 2, size: 2, number: 1, first: false, last: true,
      numberOfElements: 2, empty: false,
    });
    queryClient.setQueryData<SceneExecutionHistoryPage>(successOnlyKey, {
      content: [historyRow('157')],
      totalElements: 1, totalPages: 1, size: 2, number: 0, first: true, last: true,
      numberOfElements: 1, empty: false,
    });

    const historyRequest = vi.fn(async () => queryClient.getQueryData<SceneExecutionHistoryPage>(pageZeroKey)!);
    const observer = new QueryObserver(queryClient, {
      queryKey: pageZeroKey,
      queryFn: historyRequest,
      staleTime: Infinity,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    vi.spyOn(services.sceneRepository, 'execute').mockResolvedValue(execution);
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useExecuteScene(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ id: '31', idempotencyKey: 'scene-execute-160' });
    });

    const pageZeroAfterPost = queryClient.getQueryData<SceneExecutionHistoryPage>(pageZeroKey)!;
    const pageOneAfterPost = queryClient.getQueryData<SceneExecutionHistoryPage>(pageOneKey)!;
    expect(pageZeroAfterPost.content.map((item) => item.executionId)).toEqual(['160', '159']);
    expect(pageOneAfterPost.content.map((item) => item.executionId)).toEqual(['158', '157']);
    expect(pageZeroAfterPost).toMatchObject({ totalElements: 5, totalPages: 3, number: 0, first: true, last: false });
    expect(pageOneAfterPost).toMatchObject({ totalElements: 5, totalPages: 3, number: 1, first: false, last: false });
    expect(queryClient.getQueryData<SceneExecution>(sceneExecutionKeys.detail('160'))).toEqual(execution);
    expect(invalidate).not.toHaveBeenCalled();

    // Replaying the same accepted response is idempotent and does not alter
    // status-filtered history pages that should not contain a PENDING row.
    cacheSubmittedSceneExecution(queryClient, execution);
    expect(queryClient.getQueryData<SceneExecutionHistoryPage>(pageZeroKey)?.totalElements).toBe(5);
    expect(queryClient.getQueryData<SceneExecutionHistoryPage>(pageZeroKey)?.content
      .filter((item) => item.executionId === '160')).toHaveLength(1);
    expect(queryClient.getQueryData<SceneExecutionHistoryPage>(successOnlyKey)?.content.map((item) => item.executionId))
      .toEqual(['157']);
    expect(queryClient.getQueryData<SceneExecutionHistoryPage>(successOnlyKey)?.totalElements).toBe(1);

    const context: OwnerAuthorizationContext = {
      tenantId: 'tenant-1', userId: '4', memberships: [], permissions: [],
    };
    routeRealtimeEvent({
      event: {
        eventId: 'scene-160-running', type: 'SCENE_EXECUTION_CHANGED', tenantId: 'tenant-1',
        propertyId: '77', occurredAt: '2026-10-05T12:00:01.000Z',
        payload: {
          executionId: '160', sceneId: '31', sceneName: 'Evening', propertyId: '77',
          status: 'RUNNING', totalActions: 1, completedActions: 0, failedActions: 0,
          currentAction: { executionActionId: '201', status: 'RUNNING', requestId: 'cmd-160' },
        },
      },
      queryClient,
      authorizationContext: context,
      authorizationEvaluator: () => true,
    });

    const pageZeroAfterSse = queryClient.getQueryData<SceneExecutionHistoryPage>(pageZeroKey)!;
    expect(pageZeroAfterSse.content.filter((item) => item.executionId === '160')).toHaveLength(1);
    expect(pageZeroAfterSse.content[0]).toMatchObject({ executionId: '160', status: 'RUNNING' });
    expect(queryClient.getQueryData<SceneExecution>(sceneExecutionKeys.detail('160'))?.actions[0])
      .toMatchObject({ status: 'RUNNING', requestId: 'cmd-160' });
    expect(historyRequest).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();

    routeRealtimeEvent({
      event: {
        eventId: 'scene-160-success', type: 'SCENE_EXECUTION_CHANGED', tenantId: 'tenant-1',
        propertyId: '77', occurredAt: '2026-10-05T12:00:03.000Z',
        payload: {
          executionId: '160', sceneId: '31', sceneName: 'Evening', propertyId: '77',
          status: 'SUCCESS', totalActions: 1, completedActions: 1, failedActions: 0,
          completedAt: '2026-10-05T12:00:03.000Z',
        },
      },
      queryClient,
      authorizationContext: context,
      authorizationEvaluator: () => true,
    });
    expect(queryClient.getQueryData<SceneExecutionHistoryPage>(pageZeroKey)?.content[0])
      .toMatchObject({ executionId: '160', status: 'SUCCESS' });
    expect(queryClient.getQueryData<SceneExecution>(sceneExecutionKeys.detail('160'))?.status).toBe('SUCCESS');
    expect(historyRequest).not.toHaveBeenCalled();
    expect(invalidate.mock.calls.some(([filters]) => filters?.queryKey?.[0] === 'sceneExecutions')).toBe(false);

    unsubscribe();
    queryClient.clear();
  });
});
