'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ownerSecuritySessionsService } from '@/lib/security/sessions-service';

export const ownerSecuritySessionKeys = {
  all: ['ownerSecuritySessions'] as const,
};

export function useOwnerSecuritySessions() {
  return useQuery({
    queryKey: ownerSecuritySessionKeys.all,
    queryFn: () => ownerSecuritySessionsService.list(),
    staleTime: 30 * 1000,
    retry: false,
    refetchOnWindowFocus: true,
  });
}

export function useRevokeOwnerSecuritySession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => ownerSecuritySessionsService.revoke(id),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ownerSecuritySessionKeys.all }); },
  });
}

export function useRevokeOtherOwnerSecuritySessions() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => ownerSecuritySessionsService.revokeOthers(),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ownerSecuritySessionKeys.all }); },
  });
}
