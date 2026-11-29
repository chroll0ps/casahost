'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { services } from '@/lib/services';
import { recommendationKeys } from '@/lib/recommendations/keys';
import { OwnerRecommendation, RecommendationScheduleRequest } from '@/types/recommendation';
import { notifyOwner } from '@/components/owner/OwnerNotifications';

export function useRecommendations(propertyId?: string) {
  return useQuery<OwnerRecommendation[]>({
    queryKey: recommendationKeys.list(propertyId ?? ''),
    queryFn: () => services.recommendationRepository.list(propertyId!),
    enabled: Boolean(propertyId),
    retry: false,
  });
}

export function useAcknowledgeRecommendationPresented(propertyId: string) {
  const acknowledged = useRef(new Set<string>());
  return useMutation({
    mutationFn: async (recommendationId: string) => {
      const key = `${propertyId}:${recommendationId}`;
      if (acknowledged.current.has(key)) return;
      acknowledged.current.add(key);
      try {
        await services.recommendationRepository.presented(propertyId, recommendationId);
      } catch (error) {
        acknowledged.current.delete(key);
        throw error;
      }
    },
    retry: false,
  });
}

export function useRecommendationActions(propertyId: string) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: recommendationKeys.list(propertyId) });
  const accept = useMutation({
    mutationFn: ({ recommendationId, request }: { recommendationId: string; request: RecommendationScheduleRequest }) => services.recommendationRepository.accept(propertyId, recommendationId, request),
    retry: false,
    onSuccess: (recommendation) => {
      queryClient.setQueryData(recommendationKeys.detail(propertyId, recommendation.id), recommendation);
      void refresh();
      queryClient.invalidateQueries({ queryKey: ['schedules'] });
      notifyOwner({ tone: 'success', title: 'Schedule created', message: 'Your routine is ready for its next occurrence.' });
    },
  });
  const dismiss = useMutation({
    mutationFn: (recommendationId: string) => services.recommendationRepository.dismiss(propertyId, recommendationId),
    retry: false,
    onSuccess: (recommendation) => {
      queryClient.setQueryData(recommendationKeys.detail(propertyId, recommendation.id), recommendation);
      void refresh();
      notifyOwner({ tone: 'info', title: 'Suggestion dismissed', message: 'We will keep it out of your active suggestions.' });
    },
  });
  return { accept, dismiss };
}
