'use client';

import React from 'react';
import Link from 'next/link';
import { CalendarClock, X } from 'lucide-react';
import { OwnerButton, OwnerInput } from '@/components/owner/OwnerPrimitives';
import { OwnerCard } from '@/components/owner/OwnerUI';
import { useScenes } from '@/hooks/useScenes';
import { OwnerRecommendation, RecommendationScheduleRequest } from '@/types/recommendation';

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function localTime(value?: string | null): string {
  if (!value) return '19:00';
  return value.length >= 5 ? value.slice(0, 5) : value;
}

export function ScheduleRecommendationDialog({
  recommendation,
  propertyId,
  timezone,
  open,
  loading,
  onClose,
  onSubmit,
}: {
  recommendation: OwnerRecommendation | null;
  propertyId: string;
  timezone?: string;
  open: boolean;
  loading?: boolean;
  onClose: () => void;
  onSubmit: (request: RecommendationScheduleRequest) => void;
}) {
  const scenesQuery = useScenes({ propertyId, active: true }, { enabled: open });
  const [sceneId, setSceneId] = React.useState('');
  const [name, setName] = React.useState('Suggested routine');
  const [recurrenceType, setRecurrenceType] = React.useState<RecommendationScheduleRequest['recurrenceType']>('DAILY');
  const [startDate, setStartDate] = React.useState(today);
  const [time, setTime] = React.useState(localTime(recommendation?.suggestedLocalTime));

  React.useEffect(() => {
    if (!open) return;
    setSceneId('');
    setName('Suggested routine');
    setRecurrenceType('DAILY');
    setStartDate(today());
    setTime(localTime(recommendation?.suggestedLocalTime));
  }, [open, recommendation]);

  if (!open || !recommendation) return null;
  const scenes = scenesQuery.data ?? [];
  const canSubmit = Boolean(sceneId && name.trim() && timezone && time && startDate && !loading);
  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#14162A]/35 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <OwnerCard className="w-full max-w-lg p-6" role="dialog" aria-modal="true" aria-labelledby="schedule-suggestion-title">
      <div className="flex items-start justify-between gap-4"><div><div className="flex items-center gap-2 text-[var(--owner-primary)]"><CalendarClock className="h-4 w-4" aria-hidden="true" /><span className="text-[11px] font-semibold uppercase tracking-[.12em]">Create schedule</span></div><h2 id="schedule-suggestion-title" className="mt-2 text-lg font-semibold text-[var(--owner-text)]">Make this routine effortless</h2><p className="mt-1 text-xs leading-5 text-[var(--owner-text-muted)]">Choose the scene your home should run at {time || 'the suggested time'}.</p></div><button type="button" className="rounded-xl p-2 text-[var(--owner-text-muted)] hover:bg-[var(--owner-surface-secondary)]" onClick={onClose} aria-label="Close schedule setup"><X className="h-4 w-4" /></button></div>
      {scenesQuery.isLoading ? <div className="mt-6 h-12 animate-pulse rounded-xl bg-[var(--owner-surface-secondary)]" aria-label="Loading scenes" /> : scenesQuery.isError ? <p role="alert" className="mt-5 rounded-xl bg-[var(--owner-danger-soft)] p-3 text-xs text-[var(--owner-danger)]">Your scenes are temporarily unavailable. Please try again.</p> : scenes.length === 0 ? <div className="mt-5 rounded-xl border border-dashed border-[var(--owner-border)] p-4 text-xs text-[var(--owner-text-muted)]"><p className="font-semibold text-[var(--owner-text)]">Create a scene first</p><p className="mt-1">Schedules run an existing scene, so choose one from your scene library before continuing.</p><Link className="mt-3 inline-flex text-xs font-semibold text-[var(--owner-primary)] underline" href="/scenes" onClick={onClose}>Open scenes</Link></div> : <form className="mt-5 space-y-4" onSubmit={(event) => { event.preventDefault(); if (!canSubmit) return; onSubmit({ sceneId: Number(sceneId), name: name.trim(), timezone: timezone!, recurrenceType, localTime: time, startDate }); }}>
        <label className="block text-xs font-semibold text-[var(--owner-text)]">Scene<select className="owner-input mt-1 w-full" value={sceneId} onChange={(event) => setSceneId(event.target.value)} required><option value="">Choose an active scene</option>{scenes.map((scene) => <option key={scene.id} value={scene.id}>{scene.name}</option>)}</select></label>
        <label className="block text-xs font-semibold text-[var(--owner-text)]">Schedule name<OwnerInput className="mt-1 w-full" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required /></label>
        <div className="grid gap-3 sm:grid-cols-2"><label className="block text-xs font-semibold text-[var(--owner-text)]">Local time<input className="owner-input mt-1 w-full" type="time" value={time} onChange={(event) => setTime(event.target.value)} required /><span className="mt-1 block text-[10px] font-normal text-[var(--owner-text-muted)]">Property timezone: {timezone ?? 'not configured'}</span></label><label className="block text-xs font-semibold text-[var(--owner-text)]">Starts<input className="owner-input mt-1 w-full" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} required /></label></div>
        <label className="block text-xs font-semibold text-[var(--owner-text)]">Repeats<select className="owner-input mt-1 w-full" value={recurrenceType} onChange={(event) => setRecurrenceType(event.target.value as RecommendationScheduleRequest['recurrenceType'])}><option value="DAILY">Every day</option><option value="WEEKDAYS">Weekdays</option><option value="WEEKENDS">Weekends</option><option value="ONCE">Once</option></select></label>
        <div className="flex justify-end gap-2 pt-2"><OwnerButton variant="secondary" onClick={onClose}>Cancel</OwnerButton><OwnerButton type="submit" loading={loading} disabled={!canSubmit}>Create schedule</OwnerButton></div>
      </form>}
    </OwnerCard>
  </div>;
}
