
/**
 * CASAHOST Owner Mobile — M6-R2 TanStack Query Hooks for Schedules
 * 
 * Property-scoped query and mutation hooks for the Owner Schedule directory.
 */

import { useMutation, useQuery, useQueryClient, UseQueryResult } from '@tanstack/react-query';
import { useCallback } from 'react';
import { ensureOnlineForMutation } from '../network/connectivity';
import { OfflineCommandRejectedError } from '../api/critical-mutation';
import { scheduleService } from '../services/schedule-service';
import { scheduleKeys } from '../state/schedule-keys';
import {
  CreateScheduleRequest,
  ScheduleDetailDto,
  ScheduleRunPage,
  ScheduleSummaryDto,
  UpdateScheduleRequest,
} from '../types/schedule';

export { scheduleKeys } from '../state/schedule-keys';

/** Update every property-scoped schedule list, including filtered variants. */
function updateScheduleListCaches(
  queryClient: ReturnType<typeof useQueryClient>,
  propertyId: number,
  updater: (current: ScheduleSummaryDto[]) => ScheduleSummaryDto[]
): void {
  queryClient.setQueriesData<ScheduleSummaryDto[]>(
    {
      queryKey: scheduleKeys.byProperty(propertyId),
      // The property key is also a prefix of detail queries. Only list-shaped
      // cache entries may receive the list updater.
      predicate: (query) => Array.isArray(query.state.data),
    },
    (current) => (current ? updater(current) : current)
  );
}

/**
 * Fetch all schedules visible to the owner for the active property.
 */
export function useOwnerSchedules(
  propertyId: number | null,
  enabled?: boolean
): UseQueryResult<ScheduleSummaryDto[], Error> {
  return useQuery({
    queryKey: [...scheduleKeys.byProperty(propertyId ?? 0), { enabled }],
    queryFn: () => scheduleService.getSchedulesForProperty(propertyId!, enabled),
    enabled: propertyId != null && propertyId > 0,
    staleTime: 60_000,
  });
}

/**
 * Fetch a single schedule detail by ID for the active property.
 */
export function useOwnerSchedule(
  propertyId: number | null,
  scheduleId: number | null
): UseQueryResult<ScheduleDetailDto, Error> {
  return useQuery({
    queryKey: scheduleKeys.detail(propertyId ?? 0, scheduleId ?? 0),
    queryFn: () => scheduleService.getScheduleForProperty(propertyId!, scheduleId!),
    enabled: propertyId != null && propertyId > 0 && scheduleId != null && scheduleId > 0,
    staleTime: 60_000,
  });
}

/**
 * Fetch run history for the active property (optionally filtered by scheduleId).
 */
export function useOwnerScheduleRuns(
  propertyId: number | null,
  scheduleId?: number | null,
  params: { page?: number; limit?: number } = {}
): UseQueryResult<ScheduleRunPage, Error> {
  const page = params.page ?? 0;
  const limit = params.limit ?? 20;

  return useQuery({
    queryKey: [...scheduleKeys.runs(propertyId ?? 0, scheduleId ?? undefined), { page, limit }],
    queryFn: () =>
      scheduleService.getRunsForProperty(propertyId!, {
        scheduleId: scheduleId ?? undefined,
        page,
        limit,
      }),
    enabled: propertyId != null && propertyId > 0,
  });
}

function isScheduleVersionConflict(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;

  const candidate = error as {
    statusCode?: unknown;
    message?: unknown;
    details?: { code?: unknown };
  };
  if (candidate.statusCode !== 409) return false;

  // The mobile API client intentionally normalizes the transport error. The
  // backend's version-conflict message is stable and lets us recover only
  // from the stale-version race, without retrying unrelated 409 responses.
  return (
    candidate.details?.code === 'SCHEDULE_VERSION_CONFLICT' ||
    (typeof candidate.message === 'string' &&
      candidate.message.toLowerCase().includes('changed by another request'))
  );
}

function canReconcileScheduleUpdate(error: unknown): boolean {
  if (!error || typeof error !== 'object') return true;

  const candidate = error as { statusCode?: unknown; code?: unknown };

  // Axios timeouts are normalized with statusCode 408 even though no HTTP
  // response was received. The PUT may already have committed on the
  // backend, so treat timeout/network/unknown transport failures as
  // reconcilable before applying the explicit HTTP-status guard below.
  if (
    candidate.code === 'NETWORK_ERROR' ||
    candidate.code === 'TIMEOUT' ||
    candidate.code === 'UNKNOWN_ERROR'
  ) {
    return true;
  }

  if (typeof candidate.statusCode === 'number') {
    // A server-side failure may happen after the database commit. Explicit
    // client/authorization/validation responses must still be surfaced.
    return candidate.statusCode >= 500;
  }

  return candidate.code == null;
}

function createTogglePayload(
  current: ScheduleDetailDto,
  enabled: boolean
): UpdateScheduleRequest {
  if (
    current.version == null ||
    current.sceneId == null ||
    !current.recurrenceType ||
    !current.localTime ||
    !current.startDate
  ) {
    throw new Error('This schedule cannot be updated right now.');
  }

  return {
    propertyId: current.propertyId,
    sceneId: current.sceneId,
    name: current.name,
    description: current.description ?? null,
    iconKey: current.iconKey ?? null,
    enabled,
    timezone: current.timezone,
    recurrenceType: current.recurrenceType,
    localTime: current.localTime,
    startDate: current.startDate,
    endDate: current.endDate ?? null,
    daysOfWeek: current.daysOfWeek ?? [],
    version: current.version,
  };
}

/**
 * Lifecycle mutation for updating schedule enabled state using the versioned PUT contract.
 * The switch stays server-authoritative while the request is in flight, so a
 * rejected request can never present a fake activation in the directory.
 */
export function useUpdateSchedule(propertyId: number | null) {
  const queryClient = useQueryClient();

  const mutation = useMutation<ScheduleDetailDto, Error, { scheduleId: number; enabled: boolean }>({
    mutationFn: async ({ scheduleId, enabled }) => {
      if (propertyId == null || propertyId <= 0) {
        throw new Error('Choose the selected property before changing this schedule.');
      }

      const connectivityCheck = ensureOnlineForMutation(new OfflineCommandRejectedError(
        'You are offline. This schedule was not changed.',
        'You are offline. This schedule was not changed.'
      ));
      if (connectivityCheck) await connectivityCheck;

      // Reuse the schedule already rendered by the detail view when present.
      // A fresh GET is still required from the directory when no full detail
      // is cached; the versioned PUT remains authoritative and the explicit
      // 409 path below re-reads once when another actor changed the schedule.
      const cachedDetail = queryClient.getQueryData<ScheduleDetailDto>(
        scheduleKeys.detail(propertyId, scheduleId)
      );
      // Directory responses contain the complete versioned schedule shape.
      // Reuse that summary when a detail query has not been opened yet so a
      // toggle from the directory can dispatch its PUT without a blocking
      // read-before-write round trip.
      const cachedSummary = queryClient
        .getQueriesData<ScheduleSummaryDto[]>({ queryKey: scheduleKeys.byProperty(propertyId) })
        // The property key is a prefix of both directory and detail queries.
        // Ignore detail objects here instead of invoking `.find` on them;
        // toggles must reach the versioned PUT even after opening Details.
        .map(([, data]) => (Array.isArray(data)
          ? data.find((schedule) => schedule.id === scheduleId)
          : undefined))
        .find((schedule): schedule is ScheduleSummaryDto => Boolean(schedule));
      // Directory rows are only safe to use as the versioned PUT source when
      // they carry the server freshness marker. Older/partial rows (including
      // legacy caches) must still hydrate the authoritative detail first so
      // we never overwrite a newer schedule version.
      const reusableSummary = cachedSummary?.updatedAt ? cachedSummary : undefined;
      let current = cachedDetail ?? reusableSummary ?? await scheduleService.getScheduleForProperty(propertyId, scheduleId);
      const reconcileOrThrow = async (error: unknown): Promise<ScheduleDetailDto> => {
        // A committed PUT can still look like a failure when the response is
        // lost or cannot be reconciled locally. Confirm the authoritative
        // state once before showing an error, but never hide explicit 4xx
        // permission or validation responses.
        if (!canReconcileScheduleUpdate(error)) throw error;

        try {
          const latest = await scheduleService.getScheduleForProperty(propertyId, scheduleId);
          if (latest.enabled === enabled) return latest;
        } catch {
          // Keep the original error when authoritative confirmation is not
          // available; the screen will present its normal retry affordance.
        }
        throw error;
      };

      try {
        const payload = createTogglePayload(current, enabled);
        return await scheduleService.updateSchedule(scheduleId, payload);
      } catch (error) {
        // Recover once from the specific stale-version race. This is not a
        // general mutation retry: permission, validation, offline, and server
        // failures remain visible to the caller without replay.
        if (!isScheduleVersionConflict(error)) return reconcileOrThrow(error);

        current = await scheduleService.getScheduleForProperty(propertyId, scheduleId);
        try {
          return await scheduleService.updateSchedule(
            scheduleId,
            createTogglePayload(current, enabled)
          );
        } catch (retryError) {
          return reconcileOrThrow(retryError);
        }
      }
    },
    networkMode: 'always',
    retry: 0,
    gcTime: 0,
    onError: (_err, { scheduleId }) => {
      if (propertyId == null) return;

      // Keep both screens aligned with the server after any failed attempt.
      // Invalidating active queries refreshes them without replaying the write.
      void queryClient.invalidateQueries({
        queryKey: scheduleKeys.byProperty(propertyId),
      });
      void queryClient.invalidateQueries({
        queryKey: scheduleKeys.detail(propertyId, scheduleId),
      });
    },
    onSuccess: (updated) => {
      if (propertyId == null) return;
      queryClient.setQueryData(scheduleKeys.detail(propertyId, updated.id), updated);
      updateScheduleListCaches(queryClient, propertyId, (current) =>
        current.map((schedule) => (schedule.id === updated.id ? { ...schedule, ...updated } : schedule))
      );
      void queryClient.invalidateQueries({ queryKey: scheduleKeys.byProperty(propertyId) });
    },
  });

  const mutateToggle = useCallback(
    (scheduleId: number, enabled: boolean, options?: Parameters<typeof mutation.mutate>[1]) => {
      if (propertyId == null || propertyId <= 0) return;
      mutation.mutate({ scheduleId, enabled }, options);
    },
    [mutation, propertyId]
  );

  return { ...mutation, mutateToggle };
}

/**
 * Mutation for skipping an upcoming scheduled scene occurrence (from notification or UI).
 */
export function useSkipSchedule(propertyId: number | null) {
  const queryClient = useQueryClient();

  const mutation = useMutation<ScheduleDetailDto, Error, { scheduleId: number }>({
    mutationFn: async ({ scheduleId }) => {
      const connectivityCheck = ensureOnlineForMutation(new OfflineCommandRejectedError(
        'You are offline. This schedule was not skipped.',
        'You are offline. This schedule was not skipped.'
      ));
      if (connectivityCheck) await connectivityCheck;
      return scheduleService.skipSchedule(scheduleId);
    },
    networkMode: 'always',
    retry: 0,
    onSuccess: (updated) => {
      if (propertyId == null) return;
      queryClient.setQueryData(scheduleKeys.detail(propertyId, updated.id), updated);
      updateScheduleListCaches(queryClient, propertyId, (current) =>
        current.map((schedule) => (schedule.id === updated.id ? { ...schedule, ...updated } : schedule))
      );
      void queryClient.invalidateQueries({ queryKey: scheduleKeys.byProperty(propertyId) });
      void queryClient.invalidateQueries({ queryKey: scheduleKeys.runs(propertyId, updated.id) });
    },
  });

  const mutateSkip = useCallback(
    (scheduleId: number, options?: Parameters<typeof mutation.mutate>[1]) => {
      if (propertyId == null || propertyId <= 0) return;
      mutation.mutate({ scheduleId }, options);
    },
    [mutation, propertyId]
  );

  return { ...mutation, mutateSkip };
}

/**
 * Archive / delete schedule mutation with property cache reconciliation.
 */
export function useDeleteSchedule(propertyId: number | null) {
  const queryClient = useQueryClient();

  return useMutation<void, Error, number>({
    mutationFn: async (scheduleId: number) => {
      const connectivityCheck = ensureOnlineForMutation(new OfflineCommandRejectedError(
        'You are offline. This schedule was not deleted.',
        'You are offline. This schedule was not deleted.'
      ));
      if (connectivityCheck) await connectivityCheck;
      return scheduleService.deleteSchedule(scheduleId);
    },
    networkMode: 'always',
    retry: 0,
    gcTime: 0,
    onSuccess: (_, scheduleId) => {
      if (propertyId == null) return;
      updateScheduleListCaches(queryClient, propertyId, (current) =>
        current.filter((schedule) => schedule.id !== scheduleId)
      );
      queryClient.removeQueries({ queryKey: scheduleKeys.detail(propertyId, scheduleId) });
      void queryClient.invalidateQueries({ queryKey: scheduleKeys.byProperty(propertyId) });
    },
  });
}

/**
 * Create a new schedule definition.
 * Single-flight online write; cache updated from authoritative server response.
 */
export function useCreateSchedule(propertyId: number | null) {
  const queryClient = useQueryClient();
  return useMutation<ScheduleDetailDto, Error, CreateScheduleRequest>({
    mutationFn: async (request) => {
      if (propertyId == null || request.propertyId !== propertyId) {
        throw new Error('Choose the selected property before saving.');
      }
      const connectivityCheck = ensureOnlineForMutation(new OfflineCommandRejectedError(
        'You are offline. This schedule was not created.',
        'You are offline. This schedule was not created.'
      ));
      if (connectivityCheck) await connectivityCheck;
      return scheduleService.createSchedule(request);
    },
    networkMode: 'always',
    retry: 0,
    gcTime: 0,
    onSuccess: (created) => {
      if (propertyId == null) return;
      queryClient.setQueryData(scheduleKeys.detail(propertyId, created.id), created);
      updateScheduleListCaches(queryClient, propertyId, (current) => {
        const existing = current.some((schedule) => schedule.id === created.id);
        return existing
          ? current.map((schedule) => (schedule.id === created.id ? { ...schedule, ...created } : schedule))
          : [created, ...current];
      });
      void queryClient.invalidateQueries({ queryKey: scheduleKeys.byProperty(propertyId) });
    },
  });
}

/**
 * Full-form update mutation for replacing a schedule definition using optimistic locking (version).
 * Single-flight online write; cache updated from authoritative server response.
 */
export function useSaveSchedule(propertyId: number | null, scheduleId: number | null) {
  const queryClient = useQueryClient();
  return useMutation<ScheduleDetailDto, Error, UpdateScheduleRequest>({
    mutationFn: async (request) => {
      if (propertyId == null || scheduleId == null || request.propertyId !== propertyId) {
        throw new Error('Choose the selected property before saving.');
      }
      const connectivityCheck = ensureOnlineForMutation(new OfflineCommandRejectedError(
        'You are offline. This schedule was not saved.',
        'You are offline. This schedule was not saved.'
      ));
      if (connectivityCheck) await connectivityCheck;
      return scheduleService.updateSchedule(scheduleId, request);
    },
    networkMode: 'always',
    retry: 0,
    gcTime: 0,
    onSuccess: (updated) => {
      if (propertyId == null) return;
      queryClient.setQueryData(scheduleKeys.detail(propertyId, updated.id), updated);
      updateScheduleListCaches(queryClient, propertyId, (current) =>
        current.map((schedule) => (schedule.id === updated.id ? { ...schedule, ...updated } : schedule))
      );
      void queryClient.invalidateQueries({ queryKey: scheduleKeys.byProperty(propertyId) });
    },
  });
}
