import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useUpdateSchedule } from '@/hooks/useSchedules';

const repository = vi.hoisted(() => ({
  get: vi.fn(),
  update: vi.fn(),
}));

vi.mock('@/lib/services', () => ({
  services: {
    scheduleRepository: repository,
  },
}));

function wrapper({ children }: { children: React.ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

describe('useUpdateSchedule', () => {
  beforeEach(() => {
    repository.get.mockReset();
    repository.update.mockReset();
  });

  it('re-reads the authoritative detail before toggling an older schedule card', async () => {
    repository.get.mockResolvedValue({
      id: 'schedule-1',
      propertyId: '4',
      sceneId: '11',
      name: 'Evening comfort',
      enabled: false,
      timezone: 'UTC',
      recurrenceType: 'DAILY',
      localTime: '20:00:00',
      startDate: '2026-09-01',
      daysOfWeek: [],
      version: 8,
      description: 'Latest description',
      iconKey: 'moon',
    });
    repository.update.mockResolvedValue({
      id: 'schedule-1',
      propertyId: '4',
      sceneId: '11',
      name: 'Evening comfort',
      enabled: true,
      timezone: 'UTC',
      recurrenceType: 'DAILY',
      localTime: '20:00:00',
      startDate: '2026-09-01',
      daysOfWeek: [],
      version: 9,
    });

    const { result } = renderHook(() => useUpdateSchedule('schedule-1'), { wrapper });

    act(() => {
      result.current.mutate({
        propertyId: 4,
        sceneId: 11,
        name: 'Stale card name',
        enabled: true,
        timezone: 'UTC',
        recurrenceType: 'DAILY',
        localTime: '20:00',
        startDate: '2026-09-01',
        daysOfWeek: [],
        version: 7,
      });
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(repository.get).toHaveBeenCalledWith('schedule-1');
    expect(repository.update).toHaveBeenCalledWith('schedule-1', expect.objectContaining({
      propertyId: 4,
      sceneId: 11,
      name: 'Evening comfort',
      description: 'Latest description',
      iconKey: 'moon',
      enabled: true,
      localTime: '20:00:00',
      version: 8,
    }));
  });
});
