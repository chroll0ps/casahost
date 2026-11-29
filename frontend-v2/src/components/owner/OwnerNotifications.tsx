'use client';

import React from 'react';
import { AlertTriangle, CheckCircle2, Info, ShieldAlert, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { AssistantErrorCategory } from '@/lib/api/client';

export type OwnerNotificationTone = 'success' | 'error' | 'warning' | 'info';
export type OwnerNotification = { tone: OwnerNotificationTone; title: string; message?: string; durationMs?: number };

const EVENT_NAME = 'casahost-notification';

export function notifyOwner(notification: OwnerNotification) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<OwnerNotification>(EVENT_NAME, { detail: notification }));
}

type VisibleNotification = OwnerNotification & { id: string; paused: boolean; started: boolean; durationMs: number };
type PauseReason = 'hover' | 'focus';
type NotificationRuntime = {
  durationMs: number;
  remainingMs: number;
  startedAt: number;
  timeout?: number;
};

const tones = {
  // One compact dark shell keeps success/error feedback calm and consistent;
  // only the light semantic icon changes between tones.
  success: { icon: CheckCircle2, iconClass: 'text-[#B7F7D5]' },
  error: { icon: ShieldAlert, iconClass: 'text-[#FFD0D7]' },
  warning: { icon: AlertTriangle, iconClass: 'text-[#FFE0A3]' },
  info: { icon: Info, iconClass: 'text-[#C7D7FF]' },
};

export function OwnerNotificationViewport() {
  const [items, setItems] = React.useState<VisibleNotification[]>([]);
  const runtime = React.useRef(new Map<string, NotificationRuntime>());
  const pauseReasons = React.useRef(new Map<string, Set<PauseReason>>());
  const dismiss = React.useCallback((id: string) => {
    const entry = runtime.current.get(id);
    if (entry?.timeout) window.clearTimeout(entry.timeout);
    runtime.current.delete(id);
    pauseReasons.current.delete(id);
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);
  const schedule = React.useCallback((id: string) => {
    const entry = runtime.current.get(id);
    if (!entry) return;
    if (entry.timeout) window.clearTimeout(entry.timeout);
    entry.startedAt = Date.now();
    entry.timeout = window.setTimeout(() => dismiss(id), entry.remainingMs);
  }, [dismiss]);
  const setPauseReason = React.useCallback((id: string, reason: PauseReason, paused: boolean) => {
    const reasons = pauseReasons.current.get(id) ?? new Set<PauseReason>();
    const wasPaused = reasons.size > 0;
    if (paused) reasons.add(reason); else reasons.delete(reason);
    pauseReasons.current.set(id, reasons);
    const isPaused = reasons.size > 0;
    const entry = runtime.current.get(id);
    if (!entry) return;
    if (!wasPaused && isPaused) {
      if (entry.timeout) window.clearTimeout(entry.timeout);
      entry.timeout = undefined;
      entry.remainingMs = Math.max(0, entry.remainingMs - (Date.now() - entry.startedAt));
      setItems((current) => current.map((item) => item.id === id ? { ...item, paused: true } : item));
    } else if (wasPaused && !isPaused) {
      if (entry.remainingMs <= 0) {
        dismiss(id);
        return;
      }
      setItems((current) => current.map((item) => item.id === id ? { ...item, paused: false, started: true } : item));
      schedule(id);
    }
  }, [schedule, dismiss]);
  const show = React.useCallback((notification: OwnerNotification) => {
    const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
    // Match the approved Mobile feedback surface: routine confirmations dwell
    // for roughly one second, then leave with the shared smooth fade.
    const duration = Math.min(6000, Math.max(700, notification.durationMs ?? 1000));
    runtime.current.set(id, { durationMs: duration, remainingMs: duration, startedAt: Date.now() });
    setItems((current) => {
      const keep = current.slice(-3);
      const next = [...keep, { ...notification, id, paused: false, started: false, durationMs: duration }];
      const removed = current.filter((item) => !keep.includes(item));
      removed.forEach((item) => {
        const entry = runtime.current.get(item.id);
        if (entry?.timeout) window.clearTimeout(entry.timeout);
        runtime.current.delete(item.id);
        pauseReasons.current.delete(item.id);
      });
      return next;
    });
    const start = () => {
      if ((pauseReasons.current.get(id)?.size ?? 0) > 0) {
        setItems((current) => current.map((item) => item.id === id ? { ...item, paused: true } : item));
        return;
      }
      setItems((current) => current.map((item) => item.id === id ? { ...item, started: true } : item));
      schedule(id);
    };
    if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(start); else window.setTimeout(start, 0);
  }, [schedule]);

  React.useEffect(() => {
    const onNotification = (event: Event) => show((event as CustomEvent<OwnerNotification>).detail);
    const onApiError = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string; status?: number; code?: string; assistant?: boolean; category?: AssistantErrorCategory }>).detail;
      const pastScheduleTime = detail?.code === 'SCHEDULE_ONCE_IN_PAST';
      const assistantCopy: Record<AssistantErrorCategory, { title: string; message: string }> = {
        ASSISTANT_TEMPORARILY_UNAVAILABLE: { title: 'CasaHost is temporarily unavailable', message: 'Please try again shortly.' },
        ASSISTANT_TIMEOUT: { title: 'CasaHost took too long to respond', message: 'Please try again.' },
        ASSISTANT_INVALID_RESPONSE: { title: 'CasaHost could not prepare a safe response', message: 'Please try again or rephrase your request.' },
        ASSISTANT_CONTEXT_EXPIRED: { title: 'This CasaHost request has expired', message: 'Start a new request to continue.' },
        ASSISTANT_AUTH_REQUIRED: { title: 'Your session has expired', message: 'Sign in again to continue.' },
        ASSISTANT_FORBIDDEN: { title: 'This property is unavailable', message: 'You do not have permission to use this Assistant here.' },
        ASSISTANT_VALIDATION_ERROR: { title: 'CasaHost needs more detail', message: 'Please review the request and try again.' },
        ASSISTANT_INTERNAL_ERROR: { title: 'CasaHost could not complete that safely', message: 'Please try again.' },
      };
      const assistantFailure = detail?.assistant && detail.category ? assistantCopy[detail.category] : undefined;
      const message = pastScheduleTime ? 'Edit the schedule time before enabling it.'
        : assistantFailure?.message ?? (detail?.status === 401 ? 'Your session has expired. Sign in again to continue.'
        : detail?.status === 403 ? 'You do not have permission to perform this action.'
        : detail?.status === 404 ? 'The requested record could not be found.'
        : detail?.status === 409 ? 'This record changed or already exists. Refresh and try again.'
        : detail?.status && detail.status >= 400 && detail.status < 500 ? 'Please review the form and try again.'
        : 'The server could not complete this action. Please try again.');
      show({ tone: pastScheduleTime ? 'warning' : 'error', title: pastScheduleTime ? 'Schedule time has passed' : assistantFailure?.title ?? 'Action could not be completed', message });
    };
    window.addEventListener(EVENT_NAME, onNotification);
    window.addEventListener('casahost-api-error', onApiError);
    const currentRuntime = runtime.current;
    const currentPauseReasons = pauseReasons.current;
    return () => {
      window.removeEventListener(EVENT_NAME, onNotification);
      window.removeEventListener('casahost-api-error', onApiError);
      currentRuntime.forEach((entry) => { if (entry.timeout) window.clearTimeout(entry.timeout); });
      currentRuntime.clear();
      currentPauseReasons.clear();
    };
  }, [show]);

  return <section aria-label="Notifications" aria-live="polite" className="pointer-events-none fixed bottom-5 left-1/2 z-[80] flex w-[min(320px,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-2">
    {items.map((item) => { const style = tones[item.tone]; const Icon = style.icon; return <article key={item.id} role={item.tone === 'error' ? 'alert' : 'status'} tabIndex={0} onKeyDown={(event) => { if (event.key === 'Escape') dismiss(item.id); }} onMouseEnter={() => setPauseReason(item.id, 'hover', true)} onMouseLeave={() => setPauseReason(item.id, 'hover', false)} onFocus={() => setPauseReason(item.id, 'focus', true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPauseReason(item.id, 'focus', false); }} className="owner-toast-enter pointer-events-auto relative min-h-[58px] overflow-hidden rounded-[16px] border border-white/10 bg-[#1D2026]/[.97] px-3.5 py-3 shadow-[0_16px_42px_rgba(16,18,24,.28)] backdrop-blur-xl">
      <div className="flex items-start gap-2.5"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-white/[.09]"><Icon className={cn('h-4 w-4', style.iconClass)} /></span><div className="min-w-0 flex-1"><h2 className="text-[12px] font-semibold leading-4 text-white">{item.title}</h2>{item.message ? <p className="mt-0.5 text-[10px] leading-[1.45] text-[#D7DCE5]">{item.message}</p> : null}</div><button type="button" onClick={() => dismiss(item.id)} aria-label={`Dismiss ${item.title}`} className="rounded-[7px] p-1 text-[#AAB1BE] hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"><X className="h-3.5 w-3.5" /></button></div>
      <span aria-hidden="true" className="owner-toast-progress absolute bottom-0 left-3.5 right-3.5 h-[2px] origin-left rounded-full bg-white/35" style={{ animationDuration: `${item.durationMs}ms`, animationPlayState: item.started && !item.paused ? 'running' : 'paused' }} />
    </article>; })}
  </section>;
}
