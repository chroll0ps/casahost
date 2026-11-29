/** CASAHOST Owner Mobile — property activity query hooks. */

import { useQuery, UseQueryResult } from '@tanstack/react-query';
import { eventService } from '../services/event-service';
import { OwnerActivityEvent } from '../types/event';
import { eventKeys, mergePropertyActivity } from '../state/activity-cache';

export { eventKeys } from '../state/activity-cache';

export function useOwnerPropertyActivity(
  propertyId: number | null
): UseQueryResult<OwnerActivityEvent[], Error> {
  const remote = useQuery({
    queryKey: eventKeys.byProperty(propertyId ?? 0),
    queryFn: () => eventService.getRecentEventsForProperty(propertyId!),
    enabled: propertyId != null && propertyId > 0,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
  const commands = useQuery<OwnerActivityEvent[]>({
    queryKey: eventKeys.commands(propertyId ?? 0),
    queryFn: () => [],
    initialData: [],
    enabled: false,
    staleTime: Infinity,
  });
  const data = mergePropertyActivity(propertyId ?? 0, remote.data || [], commands.data || []);
  // Accepted command activity remains useful even when the separate Event API is unavailable.
  return data.length > 0
    ? ({ ...remote, data, isLoading: false, isPending: false, isError: false, isSuccess: true, status: 'success', error: null } as UseQueryResult<OwnerActivityEvent[], Error>)
    : remote;
}
