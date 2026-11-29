import { InfiniteData, useInfiniteQuery, useQuery, UseQueryResult } from '@tanstack/react-query';
import { activityService, ActivityFeedCategory } from '../services/activity-service';
import { activityKeys } from '../state/activity-keys';
import { OwnerActivityDetailResponse, OwnerActivityPageResponse } from '../types/activity';

export { activityKeys } from '../state/activity-keys';

export function useOwnerActivityFeed(
  propertyId: number | null,
  category: ActivityFeedCategory = 'ALL',
  limit = 20,
  enabled = true
) {
  return useInfiniteQuery<
    OwnerActivityPageResponse,
    Error,
    InfiniteData<OwnerActivityPageResponse, string | null>,
    ReturnType<typeof activityKeys.feed>,
    string | null
  >({
    queryKey: activityKeys.feed(propertyId ?? 0, category),
    queryFn: ({ pageParam }) => activityService.getActivityPage(propertyId!, {
      category,
      limit,
      cursor: pageParam,
    }),
    initialPageParam: null,
    getNextPageParam: (lastPage) => lastPage.hasMore && lastPage.nextCursor != null
      ? lastPage.nextCursor
      : undefined,
    enabled: enabled && propertyId != null && propertyId > 0,
  });
}

export function useOwnerActivityDetail(
  propertyId: number | null,
  activityKey: string | null
): UseQueryResult<OwnerActivityDetailResponse, Error> {
  return useQuery({
    queryKey: activityKeys.detail(propertyId ?? 0, activityKey ?? ''),
    queryFn: () => activityService.getActivityDetail(propertyId!, activityKey!),
    enabled: propertyId != null && propertyId > 0 && activityKey != null && activityKey.length > 0,
  });
}
