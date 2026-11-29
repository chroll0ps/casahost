import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { SseRealtimeClient } from '../SseRealtimeClient';
import { scheduleKeys, scheduleRunKeys, updateCacheForEvent } from '../realtime-cache-updaters';
import type { OwnerAuthorizationContext } from '@/types/permissions';
import type { Schedule, ScheduleRun, ScheduleRunHistoryPage } from '@/types/schedule';

class FakeEventSource {
  static instance: FakeEventSource | undefined;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private readonly listeners = new Map<string, (event: MessageEvent) => void>();

  constructor(_url: string | URL, _options?: EventSourceInit) { FakeEventSource.instance = this; }
  addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
    this.listeners.set(type, listener as (event: MessageEvent) => void);
  }
  emit(type: string, data: unknown) { this.listeners.get(type)?.({ data: JSON.stringify(data) } as MessageEvent); }
  close() {}
}

const context = {
  tenantId: 'tenant-1', userId: 'owner-1', memberships: [], permissions: [],
} satisfies OwnerAuthorizationContext;

const schedule: Schedule = {
  id: '21', propertyId: '4', propertyName: 'Villa', sceneId: '31', sceneName: 'Good Night',
  sceneActionCount: 1, name: 'Evening', enabled: true, timezone: 'UTC', recurrenceType: 'DAILY',
  localTime: '20:00:00', startDate: '2026-09-01', daysOfWeek: [], version: 1,
};

const run: ScheduleRun = {
  id: '99', scheduleId: '21', scheduleName: 'Evening', propertyId: '4', propertyName: 'Villa',
  plannedAt: '2026-09-01T20:00:00Z', status: 'TRIGGERED', sceneExecutionId: '900',
};

describe('schedule realtime normalization and targeted cache updates', () => {
  beforeEach(() => vi.stubGlobal('EventSource', FakeEventSource));
  afterEach(() => vi.unstubAllGlobals());

  it('normalizes SCHEDULE_RUN_CHANGED on the existing SSE connection', () => {
    const client = new SseRealtimeClient('/api/owner/realtime/stream', 'tenant-1');
    const listener = vi.fn();
    client.subscribe(listener);
    client.connect();
    FakeEventSource.instance?.emit('SCHEDULE_RUN_CHANGED', {
      scheduleRunId: 99, scheduleId: 21, propertyId: 4, status: 'SUCCESS', sceneExecutionId: 900,
    });
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({
      type: 'SCHEDULE_RUN_CHANGED', propertyId: '4', payload: expect.objectContaining({ status: 'SUCCESS' }),
    }));
    client.disconnect();
  });

  it('updates run detail/history and refuses a stale terminal downgrade', () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(scheduleRunKeys.detail('99'), { ...run, status: 'SUCCESS', updatedAt: '2026-09-01T20:00:02Z' });
    const page: ScheduleRunHistoryPage = { content: [run], totalElements: 1, totalPages: 1, size: 20, number: 0, first: true, last: true, numberOfElements: 1, empty: false };
    queryClient.setQueryData(scheduleRunKeys.history({ propertyId: '4' }), page);
    updateCacheForEvent({ eventId: 'run-success', type: 'SCHEDULE_RUN_CHANGED', tenantId: 'tenant-1', propertyId: '4', occurredAt: '2026-09-01T20:00:01Z', payload: { scheduleRunId: 99, scheduleId: 21, status: 'CLAIMED', updatedAt: '2026-09-01T20:00:01Z' } }, queryClient, context);
    expect(queryClient.getQueryData<ScheduleRun>(scheduleRunKeys.detail('99'))?.status).toBe('SUCCESS');
  });

  it('updates only the matching schedule detail from SCHEDULE_CHANGED', () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(scheduleKeys.detail('21'), schedule);
    updateCacheForEvent({ eventId: 'schedule-21', type: 'SCHEDULE_CHANGED', tenantId: 'tenant-1', propertyId: '4', occurredAt: new Date().toISOString(), payload: { scheduleId: 21, enabled: false, nextRunAt: null, version: 2 } }, queryClient, context);
    expect(queryClient.getQueryData<Schedule>(scheduleKeys.detail('21'))).toMatchObject({ enabled: false, nextRunAt: null, version: 2 });
  });
});
