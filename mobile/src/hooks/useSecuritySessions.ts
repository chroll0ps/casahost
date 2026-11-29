import { useMutation, useQuery, useQueryClient, UseQueryResult } from '@tanstack/react-query';
import { securitySessionService } from '../services/security-session-service';
import { OwnerSecuritySession } from '../types/security-session';

export const securitySessionKeys = {
  all: ['owner', 'security-sessions'] as const,
  detail: (id: number) => ['owner', 'security-sessions', id] as const,
};

export function useOwnerSecuritySessions(): UseQueryResult<OwnerSecuritySession[], Error> {
  return useQuery({
    queryKey: securitySessionKeys.all,
    queryFn: () => securitySessionService.listSessions(),
  });
}

export function useRevokeSecuritySession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => securitySessionService.revokeSession(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: securitySessionKeys.all });
    },
  });
}

export function useRevokeOtherSecuritySessions() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => securitySessionService.revokeOtherSessions(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: securitySessionKeys.all });
    },
  });
}
