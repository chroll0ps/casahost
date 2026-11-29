'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ownerProfileService, OwnerProfileUpdate } from '@/lib/profile/profile-service';

export const ownerProfileKeys = {
  current: ['ownerProfile', 'current'] as const,
};

export function useOwnerProfile() {
  return useQuery({
    queryKey: ownerProfileKeys.current,
    queryFn: () => ownerProfileService.getOwnerProfile(),
    staleTime: 60 * 1000,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

export function useUpdateOwnerProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (update: OwnerProfileUpdate) => ownerProfileService.updateOwnerProfile(update),
    onSuccess: (profile) => {
      queryClient.setQueryData(ownerProfileKeys.current, profile);
      queryClient.invalidateQueries({ queryKey: ['currentUser'] });
    },
  });
}
