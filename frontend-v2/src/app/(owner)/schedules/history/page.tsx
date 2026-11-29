'use client';

import { CalendarDays, ChevronLeft, ChevronRight, Download, Filter, Radio, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { OwnerCard, OwnerState } from '@/components/owner/OwnerUI';
import { ScheduleRunHistoryTable } from '@/components/schedules/ScheduleRunHistoryTable';
import { ScheduleRunAnalyticsCounts, ScheduleRunDistribution, ScheduleRunMetricCards } from '@/components/schedules/ScheduleRunAnalytics';
import { ScheduleHeader } from '@/components/schedules/SchedulePagePrimitives';
import { formatDateTime, formatRunStatus, runOccurredAt, runStatusDotTone, runStatusTone } from '@/components/schedules/scheduleUtils';
import { useOwnerProperty } from '@/hooks/useOwnerProperty';
import { useSchedules } from '@/hooks/useSchedules';
import { useScheduleRunHistory } from '@/hooks/useScheduleRuns';
import { ScheduleRun, ScheduleRunHistoryParams, ScheduleRunStatus } from '@/types/schedule';

const statuses: Array<{ value: ScheduleRunStatus; label: string }> = [
  { value: 'TRIGGERED', label: 'Triggered' },
  { value: 'SUCCESS', label: 'Success' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'SKIPPED', label: 'Skipped' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'CLAIMED', label: 'Claimed' },
];

type DateRange = '30d' | '7d' | 'custom' | 'all';

export default function ScheduleHistoryPage() {
  const { houses, isLoading: propertiesLoading } = useOwnerProperty();
  const [propertyId, setPropertyId] = useState('');
  const [scheduleId, setScheduleId] = useState('');
  const [status, setStatus] = useState<ScheduleRunStatus | ''>('');
  const [dateRange, setDateRange] = useState<DateRange>('30d');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(0);

  // Wait for the authenticated property query to settle before issuing any
  // history requests. The owner shell can render while its session is still
  // hydrating; firing schedule requests in that window creates a cached 401
  // that used to leave the page stuck on "Schedule history unavailable" even
  // after properties finished loading.
  const historyEnabled = !propertiesLoading && houses.length > 0;
  const schedulesQuery = useSchedules({ propertyId: propertyId || undefined }, { enabled: historyEnabled });
  const params = useMemo<ScheduleRunHistoryParams>(() => buildHistoryParams({ page, limit: 10, propertyId, scheduleId, status, dateRange, fromDate, toDate }), [dateRange, fromDate, page, propertyId, scheduleId, status, toDate]);
  const analyticsBaseParams = useMemo<ScheduleRunHistoryParams>(() => buildHistoryParams({ page: 0, limit: 1, propertyId, scheduleId, status: '', dateRange, fromDate, toDate }), [dateRange, fromDate, propertyId, scheduleId, toDate]);
  const historyQuery = useScheduleRunHistory(params, { enabled: historyEnabled });
  const analyticsAllQuery = useScheduleRunHistory(analyticsBaseParams, { enabled: historyEnabled });
  const analyticsSuccessQuery = useScheduleRunHistory({ ...analyticsBaseParams, status: 'SUCCESS' }, { enabled: historyEnabled });
  const analyticsFailedQuery = useScheduleRunHistory({ ...analyticsBaseParams, status: 'FAILED' }, { enabled: historyEnabled });
  const analyticsSkippedQuery = useScheduleRunHistory({ ...analyticsBaseParams, status: 'SKIPPED' }, { enabled: historyEnabled });
  const analyticsTriggeredQuery = useScheduleRunHistory({ ...analyticsBaseParams, status: 'TRIGGERED' }, { enabled: historyEnabled });
  const activityQuery = useScheduleRunHistory({ ...analyticsBaseParams, limit: 5 }, { enabled: historyEnabled });

  const pageData = historyQuery.data;
  const runs = pageData?.content ?? [];
  const latest = activityQuery.data?.content?.[0];
  const analyticsCounts: ScheduleRunAnalyticsCounts = {
    total: { value: analyticsAllQuery.data?.totalElements ?? 0, isLoading: analyticsAllQuery.isLoading, isError: Boolean(analyticsAllQuery.error) },
    success: { value: analyticsSuccessQuery.data?.totalElements ?? 0, isLoading: analyticsSuccessQuery.isLoading, isError: Boolean(analyticsSuccessQuery.error) },
    failed: { value: analyticsFailedQuery.data?.totalElements ?? 0, isLoading: analyticsFailedQuery.isLoading, isError: Boolean(analyticsFailedQuery.error) },
    skipped: { value: analyticsSkippedQuery.data?.totalElements ?? 0, isLoading: analyticsSkippedQuery.isLoading, isError: Boolean(analyticsSkippedQuery.error) },
    triggered: { value: analyticsTriggeredQuery.data?.totalElements ?? 0, isLoading: analyticsTriggeredQuery.isLoading, isError: Boolean(analyticsTriggeredQuery.error) },
  };

  if (propertiesLoading) return <OwnerState type="loading" title="Loading schedule history" message="Finding the activity recorded for your home." />;
  if (!houses.length) return <OwnerState type="empty" title="No properties assigned" message="Schedule history appears for properties connected to your account." />;
  if (historyQuery.error) return <OwnerState type="error" title="Schedule history unavailable" message="We couldn’t load your schedule history just now. Please try again." onRetry={() => historyQuery.refetch()} />;

  const clearFilters = () => { setPropertyId(''); setScheduleId(''); setStatus(''); setDateRange('30d'); setFromDate(''); setToDate(''); setPage(0); };

  return <div className="space-y-5 pb-10">
    <ScheduleHeader title="Schedule History" description="Track every scheduled automation with full visibility." action={<div className="flex flex-wrap items-center gap-2"><button type="button" onClick={clearFilters} className="inline-flex items-center gap-1.5 rounded-xl border border-[#D6D3FF] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#697087] hover:border-[#C8C4FF] hover:text-[#514AE2]"><RotateCcw className="h-3.5 w-3.5" />Clear filters</button><button type="button" onClick={() => exportVisibleRuns(runs)} disabled={!runs.length} title="Exports the visible filtered rows" className="inline-flex items-center gap-1.5 rounded-xl bg-[#5B54E8] px-3.5 py-2.5 text-xs font-semibold text-white shadow-[0_8px_18px_rgba(91,84,226,0.18)] hover:bg-[#4F48D5] disabled:cursor-not-allowed disabled:opacity-45"><Download className="h-3.5 w-3.5" />Export history</button></div>} />
    <a href="#history-context" className="sr-only focus:not-sr-only focus:inline-flex focus:rounded-xl focus:bg-white focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-[#514AE2]">Jump to run insights</a>

    <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_240px] lg:grid-cols-[minmax(0,1fr)_280px] xl:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 space-y-4">
        <OwnerCard className="p-4"><div className="flex items-center gap-2 text-xs font-semibold text-[#14162A]"><Filter className="h-4 w-4 text-[#5B54E8]" />Filter history</div><div className="mt-4 grid gap-3 min-[900px]:grid-cols-2 xl:grid-cols-4"><FilterSelect label="Property" value={propertyId} onChange={(value) => { setPropertyId(value); setScheduleId(''); setPage(0); }}><option value="">All properties</option>{houses.map((house) => <option key={house.id} value={house.id}>{house.name}</option>)}</FilterSelect><FilterSelect label="Schedule" value={scheduleId} onChange={(value) => { setScheduleId(value); setPage(0); }}><option value="">All schedules</option>{(schedulesQuery.data ?? []).map((schedule) => <option key={schedule.id} value={schedule.id}>{schedule.name}</option>)}</FilterSelect><FilterSelect label="Status" value={status} onChange={(value) => { setStatus(value as ScheduleRunStatus | ''); setPage(0); }}><option value="">All statuses</option>{statuses.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</FilterSelect><FilterSelect label="Date range" value={dateRange} onChange={(value) => { setDateRange(value as DateRange); setPage(0); }}><option value="30d">Last 30 days</option><option value="7d">Last 7 days</option><option value="custom">Custom range</option><option value="all">All time</option></FilterSelect></div>{dateRange === 'custom' ? <div className="mt-3 grid gap-3 min-[900px]:grid-cols-2"><DateFilter label="From" value={fromDate} onChange={(value) => { setFromDate(value); setPage(0); }} /><DateFilter label="To" value={toDate} onChange={(value) => { setToDate(value); setPage(0); }} /></div> : null}</OwnerCard>
        <ScheduleRunMetricCards counts={analyticsCounts} />
        {historyQuery.isLoading ? <OwnerCard className="h-64 animate-pulse bg-[#EDEDF6] p-0" /> : <ScheduleRunHistoryTable runs={runs} title="All recorded runs" />}
        {runs.length ? <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-[#85899B]">{pageData?.totalElements ?? runs.length} matching runs · Page {(pageData?.number ?? page) + 1} of {Math.max(1, pageData?.totalPages ?? 1)}</p><div className="flex items-center gap-2"><button type="button" aria-label="Previous history page" disabled={page <= 0 || historyQuery.isFetching} onClick={() => setPage((value) => Math.max(0, value - 1))} className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#E5E6EF] bg-white text-[#697087] disabled:opacity-30"><ChevronLeft className="h-4 w-4" /></button><span className="rounded-xl bg-[#F0EFFF] px-3 py-2 text-xs font-semibold text-[#514AE2]">{(pageData?.number ?? page) + 1}</span><button type="button" aria-label="Next history page" disabled={Boolean(pageData?.last) || historyQuery.isFetching} onClick={() => setPage((value) => value + 1)} className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#E5E6EF] bg-white text-[#697087] disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button></div></div> : null}
      </div>

      <aside id="history-context" className="space-y-4" aria-label="Run insights"><ScheduleRunDistribution scopeLabel="Property, schedule, and date scope" counts={analyticsCounts} /><OwnerCard className="p-5"><div className="flex items-center justify-between gap-3"><h2 className="text-sm font-semibold text-[#14162A]">Latest trigger</h2><Radio className="h-4 w-4 text-[#8B86EF]" /></div>{latest ? <div className="mt-4 rounded-2xl bg-[#F8F8FD] p-4"><p className="truncate text-xs font-semibold text-[#14162A]">{latest.scheduleName || 'Schedule unavailable'}</p><p className="mt-1 text-[11px] text-[#777B91]">{latest.propertyName || latest.propertyId}</p><p className="mt-3 text-xs font-medium text-[#514AE2]">{formatDateTime(runOccurredAt(latest), 'Not started')}</p><span className={`mt-3 inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[10px] font-semibold ${runStatusTone(latest.status)}`}><span className={`h-1.5 w-1.5 rounded-full ${runStatusDotTone(latest.status)}`} />{formatRunStatus(latest.status)}</span></div> : <p className="mt-4 rounded-2xl bg-[#F8F8FD] p-4 text-xs leading-5 text-[#85899B]">No schedule runs yet.</p>}</OwnerCard><OwnerCard className="p-5"><div className="flex items-center justify-between"><h2 className="text-sm font-semibold text-[#14162A]">Realtime activity</h2><span className="flex items-center gap-1.5 rounded-full bg-[#EAF9F1] px-2 py-1 text-[10px] font-semibold text-[#168E4D]"><span className="h-1.5 w-1.5 rounded-full bg-[#20B15A]" />Live</span></div>{activityQuery.isLoading ? <div className="mt-4 space-y-2"><div className="h-8 animate-pulse rounded-lg bg-[#F1F1F7]" /><div className="h-8 animate-pulse rounded-lg bg-[#F1F1F7]" /></div> : activityQuery.error ? <p className="mt-4 text-xs leading-5 text-[#875F31]" role="alert">Realtime activity is temporarily unavailable.</p> : activityQuery.data?.content?.length ? <div className="mt-4 space-y-3">{activityQuery.data.content.slice(0, 4).map((run) => <div key={run.id} className="flex items-center gap-2.5 text-[10px]"><span className={`h-2 w-2 shrink-0 rounded-full ${runStatusDotTone(run.status)}`} /><span className="w-[52px] shrink-0 text-[#85899B]">{formatDateTime(runOccurredAt(run), 'Not started')}</span><span className="min-w-0 flex-1 truncate font-semibold text-[#41465C]">{run.scheduleName || 'Schedule unavailable'}</span><span className={`shrink-0 rounded-md px-1.5 py-1 font-semibold ${runStatusTone(run.status)}`}>{formatRunStatus(run.status)}</span></div>)}</div> : <p className="mt-4 text-xs leading-5 text-[#85899B]">No recent activity in this scope.</p>}<p className="mt-3 text-[10px] leading-4 text-[#85899B]">Updates arrive automatically while this page is open.</p></OwnerCard></aside>
    </div>
    {historyQuery.isFetching && !historyQuery.isLoading ? <p className="text-center text-[11px] text-[#85899B]" role="status">Refreshing history…</p> : null}
  </div>;
}

function buildHistoryParams({ page, limit, propertyId, scheduleId, status, dateRange, fromDate, toDate }: { page: number; limit: number; propertyId: string; scheduleId: string; status: ScheduleRunStatus | ''; dateRange: DateRange; fromDate: string; toDate: string }): ScheduleRunHistoryParams {
  const next: ScheduleRunHistoryParams = { page, limit };
  if (propertyId) next.propertyId = propertyId;
  if (scheduleId) next.scheduleId = scheduleId;
  if (status) next.status = status;
  if (dateRange === '30d' || dateRange === '7d') {
    const now = new Date();
    const from = new Date(now);
    from.setDate(now.getDate() - (dateRange === '30d' ? 30 : 7));
    next.from = from.toISOString();
    next.to = now.toISOString();
  } else if (dateRange === 'custom') {
    if (fromDate) next.from = new Date(`${fromDate}T00:00:00`).toISOString();
    if (toDate) next.to = new Date(`${toDate}T23:59:59.999`).toISOString();
  }
  return next;
}

function FilterSelect({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: React.ReactNode }) {
  return <label className="block text-[10px] font-semibold uppercase tracking-[0.08em] text-[#85899B]">{label}<select value={value} onChange={(event) => onChange(event.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-[#E5E6EF] bg-white px-3 text-xs font-medium normal-case tracking-normal text-[#41465C] outline-none focus:border-[#5B54E8]">{children}</select></label>;
}

function DateFilter({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="block text-[10px] font-semibold uppercase tracking-[0.08em] text-[#85899B]">{label}<span className="relative mt-1.5 block"><CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8B86EF]" /><input type="date" value={value} onChange={(event) => onChange(event.target.value)} className="h-10 w-full rounded-xl border border-[#E5E6EF] bg-white pl-9 pr-2 text-xs font-medium normal-case tracking-normal text-[#41465C] outline-none focus:border-[#5B54E8]" /></span></label>;
}

function exportVisibleRuns(runs: ScheduleRun[]) {
  if (!runs || runs.length === 0 || typeof window === 'undefined') return;
  const header = ['Schedule', 'Property', 'Planned time', 'Status', 'Scene execution'];
  const lines = [header, ...runs.map((run) => [run.scheduleName, run.propertyName, run.plannedAt, run.status, run.sceneExecutionId ?? ''])].map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','));
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'casahost-schedule-history.csv';
  anchor.click();
  URL.revokeObjectURL(url);
}
