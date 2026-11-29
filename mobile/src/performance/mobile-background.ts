/**
 * Schedules non-critical Mobile work after the immediate interaction window.
 *
 * Device confirmation, optimistic state and the next Owner gesture stay on
 * the hot path. Activity projections and REST enrichment may use this helper
 * because neither is required to decide whether a command succeeded.
 */

type IdleHandle = number;
type IdleGlobal = typeof globalThis & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => IdleHandle;
  cancelIdleCallback?: (handle: IdleHandle) => void;
};

const coalescedBackgroundCancels = new Map<string, () => void>();

export function scheduleMobileBackgroundWork(
  work: () => void,
  minimumDelayMs = 75,
): () => void {
  let cancelled = false;
  let idleHandle: IdleHandle | null = null;
  const runtime = globalThis as IdleGlobal;

  const timer = setTimeout(() => {
    if (cancelled) return;
    const run = () => {
      if (!cancelled) work();
    };
    if (runtime.requestIdleCallback) {
      idleHandle = runtime.requestIdleCallback(run, { timeout: 250 });
    } else {
      run();
    }
  }, minimumDelayMs);

  return () => {
    cancelled = true;
    clearTimeout(timer);
    if (idleHandle != null) runtime.cancelIdleCallback?.(idleHandle);
  };
}

/**
 * Schedules replaceable background work (for example, refetching a property
 * Activity feed). A newer invalidation with the same key replaces the older
 * scheduled invalidation; distinct command-history rows must still be recorded
 * with the non-coalescing scheduler above.
 */
export function scheduleCoalescedMobileBackgroundWork(
  key: string,
  work: () => void,
  minimumDelayMs = 75,
  onCancel?: () => void,
): () => void {
  let cancelScheduled = () => {};
  let started = false;
  const cancel = () => {
    const wasPending = !started && coalescedBackgroundCancels.get(key) === cancel;
    cancelScheduled();
    if (coalescedBackgroundCancels.get(key) === cancel) coalescedBackgroundCancels.delete(key);
    if (wasPending) onCancel?.();
  };
  const previous = coalescedBackgroundCancels.get(key);
  previous?.();
  cancelScheduled = scheduleMobileBackgroundWork(() => {
    if (coalescedBackgroundCancels.get(key) !== cancel) return;
    started = true;
    coalescedBackgroundCancels.delete(key);
    work();
  }, minimumDelayMs);
  coalescedBackgroundCancels.set(key, cancel);
  return cancel;
}
