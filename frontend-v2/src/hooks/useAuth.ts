'use client';

import { useQuery } from '@tanstack/react-query';
import { services } from '@/lib/services';
import { User } from '@/types/domain';

export const authKeys = {
  currentUser: ['currentUser'] as const,
};

export function useCurrentUser() {
  return useQuery<User>({
    queryKey: authKeys.currentUser,
    queryFn: () => services.userRepository.getCurrentUser(),
    // Authentication is a canonical bootstrap, not a component-level retry
    // loop. A rejected session should settle quickly so route guards can send
    // the browser to sign-in instead of leaving an indefinite loader visible.
    retry: false,
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
    // The owner layout is the single auth gate. Keep mount validation enabled
    // so a revoked/expired server session is detected after a full route mount;
    // the shared query still deduplicates concurrent observers.
    refetchOnMount: true,
  });
}
