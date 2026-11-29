'use client';

import Link from 'next/link';
import { ArrowRight, CalendarClock, CheckCircle2, Layers3, PauseCircle, Plus, Sparkles, Workflow } from 'lucide-react';
import { useEffect, useState } from 'react';
import { OwnerCard, OwnerState, PropertyImage } from '@/components/owner/OwnerUI';
import { ScheduleCard } from '@/components/schedules/ScheduleCard';
import { ScheduleRunList } from '@/components/schedules/ScheduleRunList';
import { ScheduleRuleTable } from '@/components/schedules/ScheduleRuleTable';
import { ScheduleEmpty, ScheduleHeader, ScheduleMetric } from '@/components/schedules/SchedulePagePrimitives';
import { ScheduleToggle } from '@/components/schedules/ScheduleToggle';
import { useOwnerProperty } from '@/hooks/useOwnerProperty';
import { useSchedules } from '@/hooks/useSchedules';
import { useScheduleRunHistory } from '@/hooks/useScheduleRuns';
import { formatDateTime, formatTime, recurrenceLabel } from '@/components/schedules/scheduleUtils';
import { useAuthStore } from '@/lib/stores/useAuthStore';
import { useRules } from '@/hooks/useRules';
import { scenePresentationImage } from '@/components/scenes/scenePresentation';

export default function SchedulesPage() {
  const role = useAuthStore((state) => state.user?.role);
  const canManage = role !== 'authorized_member' && role !== 'guest';
  const { houses, selectedProperty, selectedPropertyId, isLoading: propertiesLoading } = useOwnerProperty();
  const [rulePage, setRulePage] = useState(0);
  const [runPage, setRunPage] = useState(0);
  const schedulesQuery = useSchedules({ propertyId: selectedPropertyId });
  const runsQuery = useScheduleRunHistory({ propertyId: selectedPropertyId, page: runPage, limit: 5 });
  const rulesQuery = useRules({ propertyId: selectedPropertyId });
  useEffect(() => { setRulePage(0); setRunPage(0); }, [selectedPropertyId]);

  if (propertiesLoading || schedulesQuery.isLoading) {
    return <div className="px-1 pt-3"><ScheduleHeader title="Schedules & Automations" description="Plan scenes and routines for every moment." /><div className="mt-5"><ScheduleEmpty title="Loading your schedules" message="We’re bringing your routines into view." /></div></div>;
  }
  if (!houses.length) return <OwnerState type="empty" title="No properties assigned" message="Schedules will appear when a property is connected to your account." />;
  if (schedulesQuery.error) return <OwnerState type="error" title="Schedules unavailable" message="We couldn’t load your schedules just now. Please try again." onRetry={() => schedulesQuery.refetch()} />;

  const schedules = schedulesQuery.data ?? [];
  const enabled = schedules.filter((schedule) => schedule.enabled);
  const next = enabled
    .filter((schedule) => schedule.nextRunAt && Number.isFinite(Date.parse(schedule.nextRunAt)))
    .sort((left, right) => Date.parse(left.nextRunAt as string) - Date.parse(right.nextRunAt as string))[0];
  const runs = runsQuery.data?.content ?? [];
  const linkedScenes = new Set(schedules.map((schedule) => schedule.sceneId)).size;
  const coveredProperties = new Set(schedules.map((schedule) => schedule.propertyId)).size;
  const rules = rulesQuery.data ?? [];
  const orderedRules = [...rules].sort((left, right) => (right.createdAt ?? '').localeCompare(left.createdAt ?? '') || right.id.localeCompare(left.id));
  const ruleTotalPages = Math.max(1, Math.ceil(orderedRules.length / 5));
  const safeRulePage = Math.min(rulePage, ruleTotalPages - 1);
  const visibleRules = orderedRules.slice(safeRulePage * 5, safeRulePage * 5 + 5);
  const heroSchedule = next ?? schedules[0];

  return <div className="space-y-5 pb-10">
    <ScheduleHeader
      title="Schedules & Automations"
      description="Plan scenes and routines for every moment."
      action={canManage ? <Link href="/schedules/new" className="inline-flex items-center gap-2 rounded-xl bg-[#5B54E8] px-4 py-2.5 text-xs font-semibold text-white shadow-[0_8px_20px_rgba(91,84,232,0.2)] hover:bg-[#4F48D5]"><Plus className="h-4 w-4" />Create Schedule</Link> : undefined}
    />
    <a href="#schedule-context" className="sr-only focus:not-sr-only focus:inline-flex focus:rounded-xl focus:bg-white focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-[#514AE2]">Jump to schedule context</a>

    <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_240px] lg:grid-cols-[minmax(0,1fr)_280px] xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-5">
        <section className="relative min-h-[205px] overflow-hidden rounded-[var(--owner-radius-lg)] border border-[var(--owner-border)] bg-[var(--owner-surface)] shadow-[var(--owner-shadow-card)]">
          {heroSchedule ? <PropertyImage src={scenePresentationImage({ id: heroSchedule.sceneId, name: heroSchedule.sceneName || heroSchedule.name, iconKey: heroSchedule.sceneIconKey ?? heroSchedule.iconKey })} alt="" className="absolute inset-0 h-full w-full object-cover opacity-90" /> : null}
          <div className="absolute inset-0 bg-gradient-to-r from-[var(--owner-surface)] via-[var(--owner-surface)]/90 to-transparent" />
          <div className="relative flex min-h-[205px] max-w-xl flex-col justify-center p-7 text-[var(--owner-text)]">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--owner-primary)]">{selectedProperty?.name ?? 'Selected property'}</p>
            <h2 className="mt-2 max-w-sm text-[28px] font-semibold leading-[1.12] tracking-[-0.05em]">Automate your day, effortlessly.</h2>
            <p className="mt-3 max-w-sm text-[13px] leading-5 text-[var(--owner-text-secondary)]">Schedule saved scenes at real local times and follow their execution history.</p>
            {canManage ? <Link href="/schedules/new" className="mt-4 inline-flex w-fit items-center gap-2 rounded-xl bg-[#5B54E8] px-4 py-2.5 text-xs font-semibold text-white shadow-[0_8px_22px_rgba(91,84,232,0.2)]">Create a routine <ArrowRight className="h-3.5 w-3.5" /></Link> : null}
          </div>
        </section>

        <section id="all-schedules">
          <div className="mb-3 flex items-end justify-between gap-3"><div><h2 className="text-base font-semibold text-[#14162A]">All Schedules <span className="ml-1 text-xs font-normal text-[#85899B]">{schedules.length}</span></h2><p className="mt-1 text-[11px] text-[#85899B]">Every routine is linked to a saved scene.</p></div><Link href="/schedules/history" className="text-xs font-semibold text-[#514AE2]">View history <ArrowRight className="ml-1 inline h-3 w-3" /></Link></div>
          {schedules.length ? <div className="grid gap-3 min-[900px]:grid-cols-2 xl:grid-cols-3">{schedules.map((schedule) => <ScheduleCard key={schedule.id} schedule={schedule} />)}</div> : <ScheduleEmpty title="No schedules yet" message="Create a schedule to let one of your saved scenes happen at just the right time." action={canManage ? <Link href="/schedules/new" className="inline-flex items-center gap-2 rounded-xl bg-[#5B54E8] px-4 py-2.5 text-xs font-semibold text-white"><Plus className="h-4 w-4" />Create schedule</Link> : undefined} />}
        </section>

        <div className="grid items-start gap-5 min-[900px]:grid-cols-[0.96fr_1.04fr]">
          <OwnerCard className="overflow-hidden p-0">
            <div className="flex items-center justify-between px-5 py-4"><div><h2 className="text-sm font-semibold text-[var(--owner-text)]">Quick Rules</h2><p className="mt-1 text-[11px] text-[var(--owner-text-muted)]">Device signals that can start a saved scene.</p></div><Workflow className="h-4 w-4 text-[var(--owner-primary)]" /></div>
            {rulesQuery.isLoading ? <div className="space-y-2 border-t border-[var(--owner-border-subtle)] p-4" aria-label="Loading rules">{[1, 2, 3].map((row) => <div key={row} className="h-11 animate-pulse rounded-xl bg-[var(--owner-surface-hover)]" />)}</div> : rulesQuery.error ? <div className="border-t border-[var(--owner-border-subtle)] p-4 text-[10px] text-[var(--owner-text-muted)]">Automation rules are unavailable right now.</div> : rules.length ? <ScheduleRuleTable rules={visibleRules} page={safeRulePage} totalPages={ruleTotalPages} onPageChange={setRulePage} /> : <div className="border-t border-[var(--owner-border-subtle)] p-5"><div className="rounded-xl border border-dashed border-[var(--owner-border)] bg-[var(--owner-surface-secondary)] p-4"><p className="text-[10px] font-medium text-[var(--owner-text-secondary)]">No automation rules</p><p className="mt-1 text-[9px] leading-4 text-[var(--owner-text-muted)]">Create a real device-triggered rule in Automations.</p></div></div>}
            <div className="border-t border-[var(--owner-border-subtle)] px-5 py-3"><Link href="/automations" className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--owner-primary)]">View all rules <ArrowRight className="h-3 w-3" /></Link></div>
          </OwnerCard>
          {runsQuery.isLoading ? <OwnerCard className="h-72 animate-pulse bg-[#EDEDF6] p-0" aria-label="Loading recent schedule activity" /> : runsQuery.error ? <OwnerCard className="p-5 text-xs text-[#777B91]">Recent activity is unavailable right now.</OwnerCard> : <ScheduleRunList runs={runs} page={runPage} totalPages={runsQuery.data?.totalPages ?? 1} onPageChange={setRunPage} />}
        </div>
      </div>

      <aside id="schedule-context" className="space-y-4" aria-label="Schedule context">
        <OwnerCard className="p-5">
          <div className="flex items-center justify-between gap-3"><div><h2 className="text-sm font-semibold text-[#14162A]">Next Scheduled</h2><p className="mt-1 text-[11px] text-[#85899B]">Your next automatic moment.</p></div><span className="rounded-full bg-[#EAF9F1] px-2 py-1 text-[9px] font-semibold text-[#168E4D]">{next ? 'Active' : 'Quiet'}</span></div>
          {next ? <div className="mt-4"><Link href={`/schedules/${next.id}`} className="block rounded-2xl bg-[#F8F8FD] p-4 transition hover:bg-[#F2F1FF]"><div className="flex items-start gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FFF5E9] text-[#F59E0B]"><CalendarClock className="h-5 w-5" /></span><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-[#14162A]">{next.name}</p><p className="mt-1 truncate text-[10px] text-[#697087]">{next.sceneName || 'Linked scene'}</p><p className="mt-2 text-[11px] font-semibold text-[#514AE2]">{formatDateTime(next.nextRunAt)}</p><p className="mt-0.5 text-[10px] text-[#777B91]">{formatTime(next.localTime)} · {recurrenceLabel(next.recurrenceType, next.daysOfWeek)}</p></div></div></Link>{canManage ? <div className="mt-3 flex items-center justify-center rounded-xl bg-[#F2F1FF] py-2"><ScheduleToggle schedule={next} /></div> : null}</div> : <div className="mt-4 rounded-2xl bg-[#F8F8FD] p-4 text-xs text-[#85899B]">No upcoming schedules.</div>}
          <Link href="#all-schedules" className="mt-4 inline-flex items-center gap-1 text-[11px] font-semibold text-[#514AE2]">View full schedule <ArrowRight className="h-3 w-3" /></Link>
        </OwnerCard>

        <OwnerCard className="p-5"><div className="flex items-center justify-between"><h2 className="text-sm font-semibold text-[#14162A]">Recommended Automations</h2><Sparkles className="h-4 w-4 text-[#B1ADEF]" /></div><div className="mt-4 rounded-2xl border border-dashed border-[#DDDCEF] bg-[#FAFAFE] p-4"><p className="text-xs font-semibold text-[#41465C]">No recommendations available</p><p className="mt-1 text-[11px] leading-5 text-[#85899B]">Personalized automation suggestions are not enabled for this account.</p></div><Link href="/automations" className="mt-4 inline-flex items-center gap-1 text-[11px] font-semibold text-[#514AE2]">Explore automations <ArrowRight className="h-3 w-3" /></Link></OwnerCard>

        <OwnerCard className="p-5"><h2 className="text-sm font-semibold text-[#14162A]">Quick Stats</h2><div className="mt-5 space-y-4"><ScheduleMetric label="Active schedules" value={enabled.length} icon={CheckCircle2} tone="green" /><ScheduleMetric label="Paused schedules" value={schedules.length - enabled.length} icon={PauseCircle} tone="orange" /><ScheduleMetric label="Linked scenes" value={linkedScenes} icon={Layers3} /><ScheduleMetric label="Properties covered" value={coveredProperties} icon={CalendarClock} /></div></OwnerCard>
      </aside>
    </div>
  </div>;
}
