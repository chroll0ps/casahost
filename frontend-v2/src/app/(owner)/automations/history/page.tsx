'use client';

import Link from 'next/link';
import { ArrowRight, Calendar, CheckCircle2, ChevronLeft, ChevronRight, Clock3, Filter, History, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useRuleExecutionHistory } from '@/hooks/useRuleExecutions';
import { useOwnerProperty } from '@/hooks/useOwnerProperty';
import { useRules } from '@/hooks/useRules';
import { OwnerCard, OwnerState } from '@/components/owner/OwnerUI';
import { AutomationHeader, AutomationIcon, MetricCard, RuleStatusBadge, inputClass, secondaryButton } from '@/components/automations/AutomationUI';
import type { RuleExecution, RuleExecutionStatus } from '@/types/rule';

const statuses: Array<'ALL' | RuleExecutionStatus> = ['ALL', 'SUCCESS', 'SKIPPED', 'FAILED'];

export default function AutomationHistoryPage() {
  const params = useSearchParams();
  const { selectedPropertyId } = useOwnerProperty();
  const rulesQuery = useRules({ propertyId: selectedPropertyId });
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState<'ALL' | RuleExecutionStatus>('ALL');
  const [ruleId, setRuleId] = useState(params.get('ruleId') ?? '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const historyQuery = useRuleExecutionHistory({ propertyId: selectedPropertyId, ruleId: ruleId || undefined, status: status === 'ALL' ? undefined : status, from: from || undefined, to: to || undefined, page, limit: 10 });
  const records = historyQuery.data?.content ?? [];
  const visible = records.filter((execution) => `${execution.ruleName ?? ''} ${execution.propertyName ?? ''}`.toLowerCase().includes(search.toLowerCase()));
  const selected = visible.find((execution) => execution.id === selectedId) ?? visible[0];

  useEffect(() => {
    if (!selectedId && visible[0]) setSelectedId(visible[0].id);
    else if (selectedId && !visible.some((item) => item.id === selectedId)) setSelectedId(visible[0]?.id ?? null);
  }, [selectedId, visible]);

  if (historyQuery.isLoading) return <OwnerState type="loading" title="Loading execution history" message="Gathering recent automation activity." />;
  if (historyQuery.error) return <OwnerState type="error" title="History unavailable" message="We couldn't load automation executions right now." onRetry={() => void historyQuery.refetch()} />;

  return <div className="space-y-5 pb-10">
    <AutomationHeader title="Execution history" description="Monitor all automation activity across your property." action={<Link href="/automations" className={secondaryButton}>Back to automations <ArrowRight className="h-3.5 w-3.5" /></Link>} />
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
      <main className="min-w-0 space-y-5">
    <div className="flex flex-wrap items-center gap-2 rounded-[18px] border border-[#E7E7F0] bg-white p-2">
      <div className="relative min-w-[220px] flex-1"><label className="sr-only" htmlFor="execution-search">Search executions</label><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9295A8]" /><input id="execution-search" className={`${inputClass} pl-9`} placeholder="Search executions on this page…" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
      {statuses.map((item) => <button type="button" key={item} onClick={() => { setStatus(item); setPage(0); }} aria-pressed={status === item} className={`rounded-xl px-3 py-2 text-xs font-semibold ${status === item ? 'bg-[#F0EFFF] text-[#514AE2]' : 'text-[#777B91] hover:bg-[#F8F8FC]'}`}>{item === 'ALL' ? 'All runs' : item.charAt(0) + item.slice(1).toLowerCase()}</button>)}
      <button type="button" aria-expanded={filtersOpen} aria-label="More history filters" onClick={() => setFiltersOpen((open) => !open)} className={`flex h-9 w-9 items-center justify-center rounded-xl border ${filtersOpen ? 'border-[#BEB9FF] bg-[#F0EFFF] text-[#5B54E8]' : 'border-[#ECECF3] text-[#777B91]'}`}><Filter className="h-4 w-4" /></button>
      {filtersOpen ? <div className="basis-full grid gap-2 border-t border-[#F0F0F5] pt-3 sm:grid-cols-3"><label className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#85899B]">Automation<select aria-label="Filter by automation" className={`${inputClass} mt-1`} value={ruleId} onChange={(event) => { setRuleId(event.target.value); setPage(0); }}><option value="">All automations</option>{(rulesQuery.data ?? []).map((rule) => <option key={rule.id} value={rule.id}>{rule.name}</option>)}</select></label><label className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#85899B]">From<input aria-label="History start date" type="date" className={`${inputClass} mt-1`} value={from} onChange={(event) => { setFrom(event.target.value); setPage(0); }} /></label><label className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#85899B]">To<input aria-label="History end date" type="date" className={`${inputClass} mt-1`} value={to} onChange={(event) => { setTo(event.target.value); setPage(0); }} /></label></div> : null}
    </div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><MetricCard icon={History} label="Total runs" value={historyQuery.data?.totalElements ?? visible.length} /><MetricCard icon={CheckCircle2} label="Successful" value={visible.filter((item) => item.status === 'SUCCESS').length} tone="green" /><MetricCard icon={Filter} label="Skipped" value={visible.filter((item) => item.status === 'SKIPPED').length} tone="orange" /><MetricCard icon={Clock3} label="Avg. runtime" value={averageDuration(visible)} tone="blue" /></div>
    <div>
      <OwnerCard className="overflow-hidden p-0">
        <div className="hidden grid-cols-[minmax(0,1.2fr)_150px_100px_110px_120px_70px_24px] gap-3 border-b border-[#ECECF4] bg-[#FCFCFF] px-5 py-3 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#85899B] sm:grid"><span>Automation</span><span>Trigger Type</span><span>Result</span><span>Scene</span><span>Triggered At</span><span>Duration</span><span /></div>
        {visible.length ? <ul aria-label="Automation execution history">{visible.map((execution) => <ExecutionRow key={execution.id} execution={execution} selected={execution.id === selected?.id} onSelect={() => setSelectedId(execution.id)} />)}</ul> : <div className="p-8"><OwnerState type="empty" title="No executions match" message="Try another status, automation, date, or search term." /></div>}
        <div className="flex items-center justify-between gap-3 px-5 py-4"><p className="text-[11px] text-[#85899B]">Showing {visible.length} of {historyQuery.data?.totalElements ?? 0} returned executions</p><div className="flex items-center gap-1"><button type="button" aria-label="Previous page" className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E7E7F0] text-[#697087] disabled:opacity-40" disabled={page === 0} onClick={() => setPage((current) => Math.max(0, current - 1))}><ChevronLeft className="h-4 w-4" /></button><span className="px-2 text-xs font-semibold text-[#514AE2]">{page + 1}</span><button type="button" aria-label="Next page" className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E7E7F0] text-[#697087] disabled:opacity-40" disabled={(historyQuery.data?.last ?? true)} onClick={() => setPage((current) => current + 1)}><ChevronRight className="h-4 w-4" /></button></div></div>
      </OwnerCard>
    </div>
      </main>
      <ExecutionRail execution={selected} />
    </div>
  </div>;
}

function ExecutionRow({ execution, selected, onSelect }: { execution: RuleExecution; selected: boolean; onSelect: () => void }) {
  return <li><button type="button" onClick={onSelect} aria-pressed={selected} className={`grid w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 border-b border-[#F0F0F5] px-4 py-3 text-left transition sm:grid-cols-[minmax(0,1.2fr)_150px_100px_110px_120px_70px_24px] sm:px-5 ${selected ? 'bg-[#FAF9FF] ring-1 ring-inset ring-[#8C86FF]' : 'hover:bg-[#FCFBFF]'}`}>
    <div className="flex min-w-0 items-center gap-3"><AutomationIcon iconKey={execution.ruleIconKey ?? execution.ruleName} className="h-9 w-9 rounded-xl" /><div className="min-w-0"><p className="truncate text-xs font-semibold text-[#343951]">{execution.ruleName || 'Automation execution'}</p><p className="mt-1 truncate text-[10px] text-[#85899B]">{new Date(execution.triggeredAt).toLocaleString()}</p></div></div>
    <span className="hidden truncate text-[11px] text-[#5F657C] sm:block">{execution.triggerType === 'DEVICE_STATE_CHANGED' ? 'Device state' : 'Telemetry'}</span>
    <RuleStatusBadge status={execution.status} />
    <span className="hidden truncate text-[11px] text-[#5F657C] sm:block">{execution.sceneExecutionId ? 'Scene' : '—'}</span>
    <span className="hidden truncate text-[11px] text-[#5F657C] sm:block">{new Date(execution.triggeredAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
    <span className="hidden text-[11px] text-[#5F657C] sm:block">{durationLabel(execution)}</span><ArrowRight className="hidden h-4 w-4 text-[#9699A8] sm:block" />
  </button></li>;
}

function durationLabel(execution: RuleExecution): string { if (!execution.startedAt || !execution.completedAt) return '—'; const duration = Math.max(0, new Date(execution.completedAt).getTime() - new Date(execution.startedAt).getTime()); return duration < 1000 ? `${duration}ms` : `${(duration / 1000).toFixed(1)}s`; }
function averageDuration(executions: RuleExecution[]): string { const durations = executions.flatMap((execution) => execution.startedAt && execution.completedAt ? [Math.max(0, new Date(execution.completedAt).getTime() - new Date(execution.startedAt).getTime())] : []); if (!durations.length) return 'Not available'; return `${(durations.reduce((sum, value) => sum + value, 0) / durations.length / 1000).toFixed(1)}s`; }

function ExecutionRail({ execution }: { execution?: RuleExecution }) {
  if (!execution) return <OwnerCard className="p-5"><h2 className="text-sm font-semibold text-[#20233A]">Execution details</h2><p className="mt-3 text-xs leading-5 text-[#777B91]">Select a run to inspect its trigger, outcome, and linked scene.</p></OwnerCard>;
  const snapshot = execution.triggerSnapshot ?? {};
  return <aside className="space-y-4" aria-label="Execution details"><OwnerCard className="p-5"><div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#817AFF]">Execution details</p><h2 className="mt-2 text-sm font-semibold text-[#20233A]">{execution.ruleName || 'Automation run'}</h2></div><RuleStatusBadge status={execution.status} /></div><p className="mt-4 text-xs leading-5 text-[#777B91]">{execution.failureCode?.replaceAll('_', ' ') || (execution.status === 'SUCCESS' ? 'The linked scene completed successfully.' : 'The server recorded this execution outcome.')}</p><div className="mt-5 space-y-3 border-t border-[#EEEEF4] pt-4"><RailRow label="Triggered at" value={new Date(execution.triggeredAt).toLocaleString()} /><RailRow label="Trigger type" value={execution.triggerType === 'DEVICE_STATE_CHANGED' ? 'Device state' : 'Telemetry'} /><RailRow label="Property" value={execution.propertyName || execution.propertyId} /><RailRow label="Run ID" value={execution.id} /></div><Link href={`/automations/history/${execution.id}`} className={`${secondaryButton} mt-5 w-full`}>Open full details <ArrowRight className="h-3.5 w-3.5" /></Link></OwnerCard><OwnerCard className="p-5"><h2 className="text-sm font-semibold text-[#20233A]">Trigger snapshot</h2><div className="mt-4 space-y-3"><RailRow label="Source" value={String(snapshot.sourceDeviceName ?? snapshot.sourceDeviceId ?? 'Committed event')} /><RailRow label="Previous" value={String(snapshot.previousValue ?? '—')} /><RailRow label="New value" value={String(snapshot.newValue ?? '—')} /><RailRow label="Revision" value={String(snapshot.stateRevision ?? '—')} /></div></OwnerCard></aside>;
}

function RailRow({ label, value }: { label: string; value: string }) { return <div className="flex items-start justify-between gap-3 text-xs"><span className="text-[#85899B]">{label}</span><span className="max-w-[180px] truncate text-right font-semibold text-[#41465C]">{value}</span></div>; }
