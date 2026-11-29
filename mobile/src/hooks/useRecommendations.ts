import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { recommendationKeys } from '../state/recommendation-keys';
import { recommendationService } from '../services/recommendation-service';
import { OwnerRecommendation, RecommendationScheduleRequest } from '../types/recommendation';

export function useOwnerRecommendations(propertyId: number | null) {
  return useQuery<OwnerRecommendation[], Error>({
    queryKey: recommendationKeys.byProperty(propertyId ?? 0),
    queryFn: () => recommendationService.list(propertyId!),
    enabled: propertyId != null && propertyId > 0,
    retry: false,
  });
}

export function useRecommendationActions(propertyId: number | null) {
  const queryClient = useQueryClient();
  const presented = useRef(new Set<string>());
  const refresh = () => propertyId && queryClient.invalidateQueries({ queryKey: recommendationKeys.byProperty(propertyId) });
  const presentedMutation = useMutation({
    mutationFn: async (recommendationId: number) => {
      if (!propertyId) return;
      const key = `${propertyId}:${recommendationId}`;
      if (presented.current.has(key)) return;
      presented.current.add(key);
      try { await recommendationService.presented(propertyId, recommendationId); } catch (error) { presented.current.delete(key); throw error; }
    }, retry: false,
  });
  const accept = useMutation({
    mutationFn: ({ recommendationId, request }: { recommendationId: number; request: RecommendationScheduleRequest }) => recommendationService.accept(propertyId!, recommendationId, request),
    retry: false,
    onSuccess: () => { void refresh(); void queryClient.invalidateQueries({ queryKey: ['owner', 'schedules'] }); },
  });
  const dismiss = useMutation({
    mutationFn: (recommendationId: number) => recommendationService.dismiss(propertyId!, recommendationId),
    retry: false,
    onSuccess: () => { void refresh(); },
  });
  return { presented: presentedMutation, accept, dismiss };
}
