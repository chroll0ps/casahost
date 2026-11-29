'use client';

import { useQuery } from '@tanstack/react-query';
import { services } from '@/lib/services';
import { scheduleRunKeys } from '@/lib/realtime/realtime-cache-updaters';
import { ScheduleRun, ScheduleRunHistoryPage, ScheduleRunHistoryParams } from '@/types/schedule';

export function useScheduleRunHistory(params: ScheduleRunHistoryParams = {}, options: { enabled?: boolean } = {}) {
  return useQuery<ScheduleRunHistoryPage>({
    queryKey: scheduleRunKeys.history(params),
    queryFn: () => services.scheduleRunRepository.list(params),
    enabled: options.enabled ?? true,
  });
}

export function useScheduleRun(id: string) {
  return useQuery<ScheduleRun>({ queryKey: scheduleRunKeys.detail(id), queryFn: () => services.scheduleRunRepository.get(id), enabled: Boolean(id), retry: false, refetchOnWindowFocus: true });
}
