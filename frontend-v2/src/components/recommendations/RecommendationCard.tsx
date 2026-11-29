'use client';

import React from 'react';
import { CalendarClock, Lightbulb, Loader2, X } from 'lucide-react';
import { OwnerButton } from '@/components/owner/OwnerPrimitives';
import { OwnerCard } from '@/components/owner/OwnerUI';
import { OwnerRecommendation } from '@/types/recommendation';

function formatTime(value?: string | null): string {
  if (!value) return 'this time';
  const [hours, minutes] = value.split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return value;
  const date = new Date(2000, 0, 1, hours, minutes);
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(date);
}

function actionLabel(action?: string | null, value?: string | null): string {
  const normalized = `${action ?? ''} ${value ?? ''}`.toUpperCase();
  if (normalized.includes('OFF')) return 'turn off';
  if (normalized.includes('ON')) return 'turn on';
  if (normalized.includes('CLOSE')) return 'close';
  if (normalized.includes('OPEN')) return 'open';
  return 'use';
}

export function recommendationExplanation(recommendation: OwnerRecommendation): string {
  const days = recommendation.explanation?.observed_on_n_days;
  const action = actionLabel(recommendation.normalizedAction, recommendation.normalizedValue);
  const time = formatTime(recommendation.suggestedLocalTime);
  if (typeof days === 'number' && days > 0) return `You often ${action} this around ${time} across ${days} days.`;
  return `You often ${action} this around ${time}.`;
}

export function RecommendationCard({
  recommendation,
  onPresented,
  onAccept,
  onDismiss,
  accepting = false,
  dismissing = false,
}: {
  recommendation: OwnerRecommendation;
  onPresented?: (recommendationId: string) => void;
  onAccept: () => void;
  onDismiss: () => void;
  accepting?: boolean;
  dismissing?: boolean;
}) {
  const rootRef = React.useRef<HTMLElement | null>(null);
  const presentedRef = React.useRef(false);
  React.useEffect(() => {
    const node = rootRef.current;
    if (!node || presentedRef.current || recommendation.status !== 'GENERATED') return;
    const acknowledge = () => {
      if (presentedRef.current) return;
      presentedRef.current = true;
      onPresented?.(recommendation.id);
    };
    if (typeof IntersectionObserver === 'undefined') {
      const timer = window.setTimeout(acknowledge, 0);
      return () => window.clearTimeout(timer);
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting && entry.intersectionRatio >= 0.5)) {
        acknowledge();
        observer.disconnect();
      }
    }, { threshold: [0.5] });
    observer.observe(node);
    return () => observer.disconnect();
  }, [onPresented, recommendation.id, recommendation.status]);

  const actionable = recommendation.status === 'GENERATED' || recommendation.status === 'PRESENTED';
  return <OwnerCard ref={rootRef} className="overflow-hidden p-5" aria-label="Smart suggestion"><div className="flex items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--owner-primary-soft)] text-[var(--owner-primary)]"><Lightbulb className="h-5 w-5" aria-hidden="true" /></span><div className="min-w-0 flex-1"><p className="text-[10px] font-semibold uppercase tracking-[.12em] text-[var(--owner-primary)]">Smart suggestion</p><h2 className="mt-1 text-sm font-semibold text-[var(--owner-text)]">Make a routine effortless</h2><p className="mt-2 text-xs leading-5 text-[var(--owner-text-muted)]">{recommendationExplanation(recommendation)}</p>{recommendation.suggestedLocalTime ? <p className="mt-3 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--owner-text-secondary)]"><CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />Local time · {formatTime(recommendation.suggestedLocalTime)}</p> : null}</div></div>{actionable ? <div className="mt-5 flex flex-wrap items-center gap-2"><OwnerButton onClick={onAccept} loading={accepting} disabled={dismissing}>Create schedule</OwnerButton><OwnerButton variant="ghost" onClick={onDismiss} disabled={accepting || dismissing}>{dismissing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <X className="h-4 w-4" aria-hidden="true" />}<span className="ml-1">Not interested</span></OwnerButton></div> : <p className="mt-4 text-xs font-semibold text-[var(--owner-success)]">This suggestion is no longer active.</p>}</OwnerCard>;
}
