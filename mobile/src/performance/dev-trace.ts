/**
 * Lightweight development-only timing traces for user-visible reliability
 * paths.  Traces intentionally contain only operation names, timing marks,
 * and a local correlation id; credentials, challenge values, payloads, and
 * tokens never enter the log.
 */

export type DevTraceResult = 'success' | 'failure' | 'cancelled' | 'unavailable';

export interface DevTrace {
  readonly correlationId: string;
  mark(name: string): void;
  finish(result: DevTraceResult): void;
}

function now(): number {
  const performanceApi = (globalThis as { performance?: { now?: () => number } }).performance;
  const highResolutionValue = typeof performanceApi?.now === 'function' ? performanceApi.now() : Number.NaN;
  return Number.isFinite(highResolutionValue) ? highResolutionValue : Date.now();
}

function correlationId(): string {
  // This id is diagnostic only.  It is deliberately not derived from any
  // request/challenge/credential value.
  return `perf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function startDevTrace(operation: string): DevTrace {
  const id = correlationId();
  const startedAt = now();
  const marks: { name: string; elapsedMs: number }[] = [];
  let finished = false;

  return {
    correlationId: id,
    mark(name: string) {
      if (finished || !__DEV__) return;
      marks.push({ name, elapsedMs: Math.max(0, Math.round(now() - startedAt)) });
    },
    finish(result: DevTraceResult) {
      if (finished) return;
      finished = true;
      if (!__DEV__) return;
      const durationMs = Math.max(0, Math.round(now() - startedAt));
      const markSummary = marks.map((mark) => `${mark.name}=${mark.elapsedMs}ms`).join(' ');
      console.log(`[CASAHOST perf] ${operation} ${result} correlation=${id} duration=${durationMs}ms${markSummary ? ` ${markSummary}` : ''}`);
    },
  };
}
