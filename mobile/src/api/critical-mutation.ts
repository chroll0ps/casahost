/**
 * CASAHOST Owner Mobile — Critical Mutation Policy & Safety Helper
 * 
 * CRITICAL SAFETY INVARIANT:
 * Physical hardware commands (UNLOCK, LOCK, TURN_ON, TURN_OFF, Scene execution,
 * Guest access revoke, credential rotate) MUST NEVER be queued for automatic replay
 * upon reconnection. Offline queued mutations can cause physical hazards if executed
 * unexpectedly when connectivity resumes.
 * 
 * Requirements:
 * 1. Connectivity verified before dispatch.
 * 2. If offline -> reject immediately with typed OfflineCommandRejectedError.
 * 3. Mutation is NOT paused by TanStack Query for future automatic replay (networkMode: 'always').
 * 4. Zero retries (retry: 0).
 * 5. Reconnection does NOT automatically execute or replay the mutation.
 * 6. User must explicitly invoke the action again when online.
 */

import { UseMutationOptions } from '@tanstack/react-query';
import { ensureOnlineForMutation } from '../network/connectivity';

export class OfflineCommandRejectedError extends Error {
  public readonly code = 'OFFLINE_COMMAND_REJECTED';
  public readonly safeUserMessage: string;

  constructor(
    technicalMessage: string = 'Command rejected: physical mutations are prohibited while offline to prevent delayed execution hazard.',
    safeUserMessage: string = 'Your device is currently offline. Please check your connection and try again.'
  ) {
    super(technicalMessage);
    this.name = 'OfflineCommandRejectedError';
    this.safeUserMessage = safeUserMessage;
  }
}

export interface CriticalMutationConfig<TData, TVariables> {
  mutationFn: (variables: TVariables) => Promise<TData>;
  onSuccess?: (data: TData, variables: TVariables) => void;
  onError?: (error: Error, variables: TVariables) => void;
}

/**
 * Creates TanStack Query mutation options enforcing critical physical safety invariants.
 */
export function createCriticalMutationOptions<TData, TVariables>(
  config: CriticalMutationConfig<TData, TVariables>
): UseMutationOptions<TData, Error, TVariables> {
  return {
    networkMode: 'always', // CRITICAL: Never pause or queue offline mutations
    retry: 0, // CRITICAL: Never auto-retry physical mutations
    gcTime: 0, // CRITICAL: No persistence in mutation cache
    mutationFn: async (variables: TVariables): Promise<TData> => {
      const connectivityCheck = ensureOnlineForMutation(new OfflineCommandRejectedError());
      if (connectivityCheck) await connectivityCheck;
      return await config.mutationFn(variables);
    },
    onSuccess: config.onSuccess,
    onError: config.onError,
  };
}

/**
 * Direct execution helper for non-hook environments (e.g. background tasks or direct dispatches).
 */
export async function executeCriticalCommand<TData, TVariables>(
  variables: TVariables,
  commandFn: (variables: TVariables) => Promise<TData>
): Promise<TData> {
  const connectivityCheck = ensureOnlineForMutation(new OfflineCommandRejectedError());
  if (connectivityCheck) await connectivityCheck;
  return await commandFn(variables);
}
