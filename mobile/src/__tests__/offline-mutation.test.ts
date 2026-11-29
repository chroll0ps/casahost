import {
  createCriticalMutationOptions,
  executeCriticalCommand,
  OfflineCommandRejectedError,
} from '../api/critical-mutation';
import { connectivityService, ensureOnlineForMutation } from '../network/connectivity';

describe('Offline Critical Mutation Safety Policy', () => {
  let isOnlineMock = true;

  beforeEach(() => {
    isOnlineMock = true;
    jest.spyOn(connectivityService, 'checkConnectivity').mockImplementation(async () => isOnlineMock);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('uses the warmed connectivity snapshot synchronously on the online hot path', () => {
    const connectivityProbe = jest.spyOn(connectivityService, 'checkConnectivity');
    jest.spyOn(connectivityService, 'getKnownOnline' as keyof typeof connectivityService).mockReturnValue(true);

    expect(ensureOnlineForMutation(new OfflineCommandRejectedError())).toBeUndefined();
    expect(connectivityProbe).not.toHaveBeenCalled();
  });

  it('rejects a known-offline action before the network mutation is entered', () => {
    jest.spyOn(connectivityService, 'getKnownOnline' as keyof typeof connectivityService).mockReturnValue(false);
    expect(() => ensureOnlineForMutation(new OfflineCommandRejectedError())).toThrow(OfflineCommandRejectedError);
  });

  it('TEST A: critical mutation requested while offline fails immediately without queuing network request', async () => {
    isOnlineMock = false; // Device is offline

    const mockMutationFn = jest.fn().mockResolvedValue({ success: true });
    const mutationOptions = createCriticalMutationOptions({
      mutationFn: mockMutationFn,
    });

    // Enforces networkMode always so TanStack Query never pauses or buffers offline mutations
    expect(mutationOptions.networkMode).toBe('always');
    expect(mutationOptions.retry).toBe(0);

    // Invoking mutation while offline MUST reject immediately with OfflineCommandRejectedError
    await expect(
      (mutationOptions.mutationFn as (v: { command: string }) => Promise<any>)({ command: 'UNLOCK_DOOR' })
    ).rejects.toThrow(OfflineCommandRejectedError);

    // The actual hardware network dispatch was never called
    expect(mockMutationFn).not.toHaveBeenCalled();
  });

  it('TEST B: connectivity returns -> previously failed offline mutation does NOT execute automatically', async () => {
    isOnlineMock = false;
    const mockMutationFn = jest.fn().mockResolvedValue({ success: true });
    const mutationOptions = createCriticalMutationOptions({
      mutationFn: mockMutationFn,
    });

    // Attempt offline execution
    try {
      await (mutationOptions.mutationFn as any)({ command: 'TURN_ON_HVAC' });
    } catch {
      // Expected rejection
    }

    expect(mockMutationFn).not.toHaveBeenCalled();

    // Network connectivity is restored (e.g. WiFi connects)
    isOnlineMock = true;

    // Wait a tick to ensure no background timer or queue auto-dispatches
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Invariant: Zero automatic execution occurred on reconnect
    expect(mockMutationFn).not.toHaveBeenCalled();
  });

  it('TEST C: user must explicitly invoke mutation again after reconnect to execute', async () => {
    isOnlineMock = true; // Now online
    const mockMutationFn = jest.fn().mockResolvedValue({ success: true, state: 'LOCKED' });

    const result = await executeCriticalCommand(
      { command: 'LOCK_DOOR', deviceId: 101 },
      mockMutationFn
    );

    expect(result).toEqual({ success: true, state: 'LOCKED' });
    expect(mockMutationFn).toHaveBeenCalledTimes(1);
    expect(mockMutationFn).toHaveBeenCalledWith({ command: 'LOCK_DOOR', deviceId: 101 });
  });
});
