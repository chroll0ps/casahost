'use client';

import { CalendarDays, CheckCircle2, CircleAlert, CircleDashed, CircleX } from 'lucide-react';
import type { ComponentType } from 'react';
import { OwnerCard } from '@/components/owner/OwnerUI';

export type ScheduleRunAnalyticsData = {
  total: number;
  success: number;
  failed: number;
  skipped: number;
  triggered: number;
  inProgress: number;
};

export type ScheduleRunAnalyticsCounts = {
  total: CountState;
  success: CountState;
  failed: CountState;
  skipped: CountState;
  triggered: CountState;
};

type CountState = { value: number; isLoading: boolean; isError?: boolean };

function getAnalyticsData(counts: ScheduleRunAnalyticsCounts): ScheduleRunAnalyticsData {
  return {
    total: counts.total.value,
    success: counts.success.value,
    failed: counts.failed.value,
    skipped: counts.skipped.value,
    triggered: counts.triggered.value,
    inProgress: Math.max(0, counts.total.value - counts.success.value - counts.failed.value - counts.skipped.value - counts.triggered.value),
  };
}

function isLoading(counts: ScheduleRunAnalyticsCounts): boolean {
  return Object.values(counts).some((count) => count.isLoading);
}

function hasError(counts: ScheduleRunAnalyticsCounts): boolean {
  return Object.values(counts).some((count) => count.isError);
}

export function ScheduleRunAnalytics({ counts, scopeLabel }: { counts: ScheduleRunAnalyticsCounts; scopeLabel: string }) {
  return <div className="space-y-4"><ScheduleRunMetricCards counts={counts} /><ScheduleRunDistribution counts={counts} scopeLabel={scopeLabel} /></div>;
}

export function ScheduleRunMetricCards({ counts }: { counts: ScheduleRunAnalyticsCounts }) {
  const loading = isLoading(counts);
  const data = getAnalyticsData(counts);
  if (hasError(counts)) return <OwnerCard className="p-4" role="alert"><p className="text-xs leading-5 text-[#875F31]">Run insights are temporarily unavailable. Your history table is still available below.</p></OwnerCard>;
  return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><InsightMetric label="Total runs" value={loading ? '—' : data.total} icon={CalendarDays} tone="indigo" /><InsightMetric label="Success rate" value={loading ? '—' : `${data.total > 0 ? Math.round((data.success / data.total) * 100) : 0}%`} icon={CheckCircle2} tone="green" /><InsightMetric label="Failed runs" value={loading ? '—' : data.failed} icon={CircleX} tone="red" /><InsightMetric label="Skipped runs" value={loading ? '—' : data.skipped} icon={CircleAlert} tone="orange" /></div>;
}

export function ScheduleRunDistribution({ counts, scopeLabel }: { counts: ScheduleRunAnalyticsCounts; scopeLabel: string }) {
  const loading = isLoading(counts);
  const data = getAnalyticsData(counts);
  return <OwnerCard className="p-5"><div className="flex items-start justify-between gap-3"><div><h2 className="text-sm font-semibold text-[#14162A]">Run insights</h2><p className="mt-1 text-[11px] text-[#85899B]">{scopeLabel}</p></div><CircleDashed className="h-4 w-4 text-[#8B86EF]" aria-hidden="true" /></div>{hasError(counts) ? <p className="mt-5 rounded-2xl bg-[#FFF8F0] p-4 text-xs leading-5 text-[#875F31]" role="alert">Run distribution is temporarily unavailable.</p> : <RunDonut values={data} loading={loading} />}</OwnerCard>;
}

function InsightMetric({ label, value, icon: Icon, tone }: { label: string; value: string | number; icon: ComponentType<{ className?: string }>; tone: 'indigo' | 'green' | 'red' | 'orange' }) {
  const tones = { indigo: 'bg-[#F0EFFF] text-[#514AE2]', green: 'bg-[#EAF9F1] text-[#168E4D]', red: 'bg-[#FFF0F0] text-[#C83D3D]', orange: 'bg-[#FFF7E9] text-[#B16A00]' };
  return <OwnerCard className="p-3"><div className="flex items-center gap-2.5"><span className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${tones[tone]}`}><Icon className="h-4 w-4" aria-hidden="true" /></span><div className="min-w-0"><p className="text-[10px] text-[#777B91]">{label}</p><p className="mt-0.5 text-lg font-semibold tracking-tight text-[#14162A]">{value}</p></div></div></OwnerCard>;
}

function RunDonut({ values, loading }: { values: ScheduleRunAnalyticsData; loading: boolean }) {
  const segments = [
    { label: 'Success', value: values.success, color: '#20B15A' },
    { label: 'Failed', value: values.failed, color: '#EF4444' },
    { label: 'Skipped', value: values.skipped, color: '#9296A7' },
    { label: 'Triggered', value: values.triggered, color: '#5B54E8' },
    { label: 'In progress', value: values.inProgress, color: '#F59E0B' },
  ].filter((segment) => segment.value > 0);
  const circumference = 2 * Math.PI * 42;
  let offset = 0;

  return <div className="mt-5"><div className="flex items-center gap-5"><div className="relative h-[132px] w-[132px] shrink-0"><svg viewBox="0 0 100 100" className="h-full w-full" role="img" aria-label={loading ? 'Run distribution loading' : `Run distribution: ${values.total} total runs`}><circle cx="50" cy="50" r="42" fill="none" stroke="#F0F0F5" strokeWidth="11" />{!loading && values.total > 0 ? segments.map((segment) => { const length = circumference * (segment.value / values.total); const dashOffset = -offset; offset += length; return <circle key={segment.label} cx="50" cy="50" r="42" fill="none" stroke={segment.color} strokeWidth="11" strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={dashOffset} transform="rotate(-90 50 50)" />; }) : null}</svg><div className="absolute inset-0 flex flex-col items-center justify-center"><strong className="text-xl font-semibold tracking-[-0.04em] text-[#14162A]">{loading ? '—' : values.total}</strong><span className="text-[9px] text-[#85899B]">Total runs</span></div></div><div className="min-w-0 flex-1 space-y-2">{segments.length ? segments.map((segment) => <div key={segment.label} className="flex items-center justify-between gap-2 text-[11px]"><span className="flex min-w-0 items-center gap-2 text-[#697087]"><span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: segment.color }} />{segment.label}</span><strong className="text-[#41465C]">{segment.value} <span className="font-normal text-[#85899B]">({Math.round((segment.value / values.total) * 100)}%)</span></strong></div>) : <p className="text-xs leading-5 text-[#85899B]">No runs in this scope yet.</p>}</div></div><p className="mt-4 text-[10px] leading-4 text-[#85899B]">Counts follow property, schedule, and date filters. Status filters the table only.</p></div>;
}
