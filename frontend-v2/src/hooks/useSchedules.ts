'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { services } from '@/lib/services';
import { scheduleKeys } from '@/lib/realtime/realtime-cache-updaters';
import { CreateScheduleRequest, Schedule, UpdateScheduleRequest } from '@/types/schedule';
import { notifyOwner } from '@/components/owner/OwnerNotifications';

export function useSchedules(params: { propertyId?: string; enabled?: boolean } = {}, options: { enabled?: boolean } = {}) {
  return useQuery<Schedule[]>({
    queryKey: scheduleKeys.list(params),
    queryFn: () => services.scheduleRepository.list(params),
    enabled: options.enabled ?? true,
  });
}

export function useSchedule(id: string) {
  return useQuery<Schedule>({ queryKey: scheduleKeys.detail(id), queryFn: () => services.scheduleRepository.get(id), enabled: Boolean(id), retry: false, refetchOnWindowFocus: true });
}

export function useCreateSchedule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: CreateScheduleRequest) => services.scheduleRepository.create(request),
    onSuccess: (schedule) => {
      queryClient.setQueryData(scheduleKeys.detail(schedule.id), schedule);
      queryClient.invalidateQueries({ queryKey: scheduleKeys.all });
      notifyOwner({ tone: 'success', title: 'Schedule created', message: 'Your schedule is ready for its next occurrence.' });
    },
  });
}

export function useUpdateSchedule(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (request: UpdateScheduleRequest) => {
      // Schedule cards can be rendered from a slightly older directory
      // snapshot while the scheduler/realtime stream advances the optimistic
      // version.  A toggle is still a full versioned replacement on the
      // backend, so always build it from the latest authoritative detail.
      // This avoids turning a valid enable/disable tap into a stale-version
      // conflict while preserving every current schedule field.
      const current = await services.scheduleRepository.get(id);
      if (String(current.propertyId) !== String(request.propertyId)) {
        throw new Error('This schedule is no longer available for the selected property.');
      }

      const authoritativeRequest: UpdateScheduleRequest = {
        propertyId: Number(current.propertyId),
        sceneId: Number(current.sceneId),
        name: current.name,
        ...(current.description ? { description: current.description } : {}),
        ...(current.iconKey ? { iconKey: current.iconKey } : {}),
        enabled: request.enabled,
        timezone: current.timezone,
        recurrenceType: current.recurrenceType,
        localTime: current.localTime,
        startDate: current.startDate,
        ...(current.endDate ? { endDate: current.endDate } : {}),
        daysOfWeek: current.recurrenceType === 'CUSTOM_DAYS' ? current.daysOfWeek : [],
        version: current.version,
      };

      return services.scheduleRepository.update(id, authoritativeRequest);
    },
    onSuccess: (schedule) => {
      queryClient.setQueryData(scheduleKeys.detail(schedule.id), schedule);
      for (const [queryKey, data] of queryClient.getQueriesData<Schedule[]>({ queryKey: scheduleKeys.all })) {
        if (!Array.isArray(data) || !data.some((item) => item.id === schedule.id)) continue;
        queryClient.setQueryData<Schedule[]>(queryKey, data.map((item) => item.id === schedule.id ? schedule : item));
      }
      queryClient.invalidateQueries({ queryKey: scheduleKeys.all });
    },
  });
}

export function useArchiveSchedule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => services.scheduleRepository.archive(id),
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: scheduleKeys.detail(id) });
      queryClient.invalidateQueries({ queryKey: scheduleKeys.all });
      notifyOwner({ tone: 'success', title: 'Schedule archived', message: 'The schedule has been removed from your active routines.' });
    },
  });
}
