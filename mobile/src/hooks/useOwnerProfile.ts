import { useMutation, useQuery, useQueryClient, UseQueryResult } from '@tanstack/react-query';
import { ownerProfileService } from '../profile/profile-service';
import { OwnerProfile, OwnerProfileUpdate } from '../profile/types';

export const ownerProfileKeys = {
  detail: ['owner', 'profile'] as const,
};

export function useOwnerProfile(): UseQueryResult<OwnerProfile, Error> {
  return useQuery({
    queryKey: ownerProfileKeys.detail,
    queryFn: () => ownerProfileService.getOwnerProfile(),
  });
}

export function useUpdateOwnerProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (update: OwnerProfileUpdate) => ownerProfileService.updateOwnerProfile(update),
    onSuccess: async (profile) => {
      queryClient.setQueryData(ownerProfileKeys.detail, profile);
      await queryClient.invalidateQueries({ queryKey: ownerProfileKeys.detail });
    },
  });
}
