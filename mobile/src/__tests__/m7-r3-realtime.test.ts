import { QueryClient } from '@tanstack/react-query';
import { activityKeys } from '../state/activity-keys';
import { sceneKeys } from '../state/scene-keys';
import { PageResponse, SceneExecutionDto, SceneExecutionSummaryDto } from '../types/scene';
import { configureOwnerRealtime, ownerRealtime } from '../realtime/owner-realtime';
import { realtimeClient } from '../realtime/realtime-client';
import { cacheSubmittedSceneExecution } from '../state/scene-execution-cache';

describe('M7-R3 canonical Activity realtime reconciliation', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    realtimeClient.disconnect();
  });

  it('patches a cached Scene execution summary in place without list/detail/scene refetches', () => {
    const queryClient = new QueryClient();
    configureOwnerRealtime(queryClient);
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries').mockResolvedValue({} as never);
    const queryKey = [...sceneKeys.executions(4), { page: 0, limit: 20, status: null }] as const;
    const row: SceneExecutionSummaryDto = {
      executionId: 12, sceneId: 8, sceneName: 'Evening', propertyId: 4,
      status: 'PENDING', totalActions: 2, completedActions: 0, failedActions: 0,
    };
    const page: PageResponse<SceneExecutionSummaryDto> = { content: [row], totalElements: 1, totalPages: 1 };
    queryClient.setQueryData(queryKey, page);

    realtimeClient._emitMockEvent('SCENE_EXECUTION_CHANGED', {
      propertyId: 4,
      sceneId: 8,
      executionId: 12,
      status: 'RUNNING',
      totalActions: 2,
      completedActions: 1,
      failedActions: 0,
    });

    expect(queryClient.getQueryData<PageResponse<SceneExecutionSummaryDto>>(queryKey)?.content[0])
      .toEqual(expect.objectContaining({ status: 'RUNNING', completedActions: 1 }));
    expect(invalidate).not.toHaveBeenCalled();
    expect(ownerRealtime).toBeDefined();
  });

  it('inserts a canonical execute response once and lets SSE update that same history row', () => {
    const queryClient = new QueryClient();
    configureOwnerRealtime(queryClient);
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries').mockResolvedValue({} as never);
    const pageZeroKey = [...sceneKeys.executions(4, 8), { page: 0, limit: 2, status: null }] as const;
    const pageOneKey = [...sceneKeys.executions(4, 8), { page: 1, limit: 2, status: null }] as const;
    const successOnlyKey = [...sceneKeys.executions(4, 8), { page: 0, limit: 2, status: 'SUCCESS' }] as const;
    const row = (executionId: number): SceneExecutionSummaryDto => ({
      executionId, sceneId: 8, sceneName: 'Evening', propertyId: 4,
      status: 'SUCCESS', totalActions: 1, completedActions: 1, failedActions: 0,
    });
    queryClient.setQueryData<PageResponse<SceneExecutionSummaryDto>>(pageZeroKey, {
      content: [row(12), row(11)], totalElements: 4, totalPages: 2, number: 0, size: 2,
    });
    queryClient.setQueryData<PageResponse<SceneExecutionSummaryDto>>(pageOneKey, {
      content: [row(10), row(9)], totalElements: 4, totalPages: 2, number: 1, size: 2,
    });
    queryClient.setQueryData<PageResponse<SceneExecutionSummaryDto>>(successOnlyKey, {
      content: [row(12)], totalElements: 1, totalPages: 1, number: 0, size: 2,
    });
    const execution: SceneExecutionDto = {
      executionId: 13, sceneId: 8, sceneName: 'Evening', propertyId: 4,
      status: 'PENDING', totalActions: 1, completedActions: 0, failedActions: 0, actions: [],
    };

    cacheSubmittedSceneExecution(queryClient, execution);
    expect(queryClient.getQueryData<PageResponse<SceneExecutionSummaryDto>>(pageZeroKey)?.content.map((item) => item.executionId))
      .toEqual([13, 12]);
    expect(queryClient.getQueryData<PageResponse<SceneExecutionSummaryDto>>(pageOneKey)?.content.map((item) => item.executionId))
      .toEqual([11, 10]);
    expect(queryClient.getQueryData<PageResponse<SceneExecutionSummaryDto>>(pageZeroKey))
      .toMatchObject({ totalElements: 5, totalPages: 3 });
    expect(queryClient.getQueryData<PageResponse<SceneExecutionSummaryDto>>(pageZeroKey)?.content.filter((item) => item.executionId === 13))
      .toHaveLength(1);

    cacheSubmittedSceneExecution(queryClient, execution);
    expect(queryClient.getQueryData<PageResponse<SceneExecutionSummaryDto>>(pageZeroKey)?.totalElements).toBe(5);
    expect(queryClient.getQueryData<PageResponse<SceneExecutionSummaryDto>>(pageZeroKey)?.content.filter((item) => item.executionId === 13))
      .toHaveLength(1);
    expect(queryClient.getQueryData<PageResponse<SceneExecutionSummaryDto>>(successOnlyKey)?.content.map((item) => item.executionId))
      .toEqual([12]);
    expect(queryClient.getQueryData<PageResponse<SceneExecutionSummaryDto>>(successOnlyKey)?.totalElements).toBe(1);

    realtimeClient._emitMockEvent('SCENE_EXECUTION_CHANGED', {
      propertyId: 4, sceneId: 8, executionId: 13, sceneName: 'Evening',
      status: 'RUNNING', totalActions: 1, completedActions: 0, failedActions: 0,
    });
    const updated = queryClient.getQueryData<PageResponse<SceneExecutionSummaryDto>>(pageZeroKey)!;
    expect(updated.content.filter((item) => item.executionId === 13)).toHaveLength(1);
    expect(updated.content[0]).toMatchObject({ executionId: 13, status: 'RUNNING' });
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('invalidates only Activity once at a terminal Scene transition and preserves terminal state over late progress', () => {
    const queryClient = new QueryClient();
    configureOwnerRealtime(queryClient);
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries').mockResolvedValue({} as never);
    const queryKey = [...sceneKeys.executions(4), { page: 0, limit: 20, status: null }] as const;
    queryClient.setQueryData<PageResponse<SceneExecutionSummaryDto>>(queryKey, {
      content: [{ executionId: 112, sceneId: 8, sceneName: 'Evening', propertyId: 4,
        status: 'RUNNING', totalActions: 2, completedActions: 1, failedActions: 0 }],
      totalElements: 1, totalPages: 1,
    });

    const success = {
      propertyId: 4, sceneId: 8, executionId: 112, status: 'SUCCESS',
      totalActions: 2, completedActions: 2, failedActions: 0,
      completedAt: '2026-01-01T10:00:03.000Z',
    };
    realtimeClient._emitMockEvent('SCENE_EXECUTION_CHANGED', success);
    realtimeClient._emitMockEvent('SCENE_EXECUTION_CHANGED', success);
    realtimeClient._emitMockEvent('SCENE_EXECUTION_CHANGED', {
      propertyId: 4, sceneId: 8, executionId: 112, status: 'RUNNING',
      totalActions: 2, completedActions: 1, failedActions: 0,
    });

    expect(queryClient.getQueryData<PageResponse<SceneExecutionSummaryDto>>(queryKey)?.content[0])
      .toEqual(expect.objectContaining({ status: 'SUCCESS', completedActions: 2 }));
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: activityKeys.property(4), refetchType: 'active' });
  });

  it('delivers terminal command SSE to the command waiter before Activity refresh work', async () => {
    const queryClient = new QueryClient();
    configureOwnerRealtime(queryClient);
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries').mockImplementation(() => new Promise(() => undefined));
    let waiterResolved = false;
    const unsubscribe = realtimeClient.subscribe('DEVICE_COMMAND_SUCCESS', () => { waiterResolved = true; });

    realtimeClient._emitMockEvent('DEVICE_COMMAND_SUCCESS', {
      propertyId: 4, deviceId: 9, requestId: 'command-immediate-1', status: 'SUCCESS',
    });

    expect(waiterResolved).toBe(true);
    expect(invalidate).not.toHaveBeenCalled();
    await new Promise((done) => setTimeout(done, 120));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: activityKeys.property(4), refetchType: 'active' });
    unsubscribe();
    queryClient.clear();
  });

  it('invalidates the property Activity feed for Rule and Schedule run updates', () => {
    const queryClient = new QueryClient();
    configureOwnerRealtime(queryClient);
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries').mockResolvedValue({} as never);

    realtimeClient._emitMockEvent('RULE_EXECUTION_CHANGED', { propertyId: 4, ruleId: 3 });
    realtimeClient._emitMockEvent('SCHEDULE_RUN_CHANGED', { propertyId: 4, scheduleId: 6 });

    expect(invalidate).toHaveBeenCalledWith({
      queryKey: activityKeys.property(4),
      refetchType: 'active',
    });
    expect(invalidate.mock.calls.filter(([input]) =>
      JSON.stringify(input) === JSON.stringify({ queryKey: activityKeys.property(4), refetchType: 'active' })
    )).toHaveLength(2);
  });
});
