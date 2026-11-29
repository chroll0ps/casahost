'use client';

import Link from 'next/link';
import { BarChart3, CalendarClock, CalendarDays, ChevronLeft, ChevronRight, Clock3, GitBranch, Grid2X2, List, MoreVertical, Pencil, PlayCircle, Plus, Settings2, Sparkles, Sun, UserRound, Zap } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useOwnerProperty } from '@/hooks/useOwnerProperty';
import { useRule, useRules } from '@/hooks/useRules';
import { useRuleExecutionHistory } from '@/hooks/useRuleExecutions';
import { useSchedules } from '@/hooks/useSchedules';
import { useDevicesByProperty } from '@/hooks/useDevices';
import { services } from '@/lib/services';
import { ruleKeys } from '@/lib/realtime/realtime-cache-updaters';
import { conditionSummary } from '@/lib/automations/conditionTree';
import { OwnerState } from '@/components/owner/OwnerUI';
import { AutomationIcon, EmptyAutomationState, RuleStatusBadge, primaryButton } from '@/components/automations/AutomationUI';
import { notifyOwner } from '@/components/owner/OwnerNotifications';
import type { CreateRuleRequest, Rule } from '@/types/rule';

type Tab = 'all' | 'active' | 'inactive' | 'schedules';
const PAGE_SIZE = 5;
const surface = 'rounded-[16px] border border-white bg-white';
const symbols: Record<string, string> = { EQ: '=', NEQ: '≠', GT: '>', GTE: '≥', LT: '<', LTE: '≤' };
const triggerSummary = (rule: Rule) => `${rule.sourceDeviceName || 'Device'} · ${rule.sourceField} ${symbols[rule.comparisonOperator] || rule.comparisonOperator} ${String(rule.comparisonValue)}`;
const dateLabel = (value?: string | null) => value ? new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Not available';

export default function AutomationsPage() {
  const { houses, selectedPropertyId, isLoading: propertyLoading } = useOwnerProperty();
  const [tab, setTab] = useState<Tab>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [layout, setLayout] = useState<'list' | 'grid'>('list');
  const [page, setPage] = useState(0);
  const rulesQuery = useRules({ propertyId: selectedPropertyId });
  const schedulesQuery = useSchedules({ propertyId: selectedPropertyId });
  const devicesQuery = useDevicesByProperty(selectedPropertyId ?? '');
  const queryClient = useQueryClient();
  const rules = useMemo(() => rulesQuery.data ?? [], [rulesQuery.data]);
  const schedules = schedulesQuery.data ?? [];
  const visibleRules = useMemo(() => rules.filter((rule) => tab === 'all' || tab === 'schedules' || (tab === 'active' ? rule.enabled : !rule.enabled)), [rules, tab]);
  const pageCount = Math.max(1, Math.ceil(visibleRules.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pageRules = visibleRules.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const selectedSummary = visibleRules.find((rule) => rule.id === selectedId) ?? pageRules[0];
  const selectedDetail = useRule(tab === 'schedules' ? '' : selectedSummary?.id ?? '');
  const selectedRule = selectedDetail.data ?? selectedSummary;
  const devices = devicesQuery.data ?? [];
  const resolveDevice = (id: number) => devices.find((device) => device.id === String(id))?.name;
  const updateRule = useMutation({
    mutationFn: async ({ rule, enabled }: { rule: Rule; enabled: boolean }) => {
      // A summary intentionally omits the condition tree. Preserve current
      // detail and version through the existing full-update contract.
      const current = await services.ruleRepository.get(rule.id);
      const request: CreateRuleRequest = {
        propertyId: Number(current.propertyId), sceneId: Number(current.sceneId), sourceDeviceId: Number(current.sourceDeviceId),
        name: current.name, description: current.description ?? undefined, iconKey: current.iconKey ?? undefined,
        enabled, triggerType: current.triggerType, sourceField: current.sourceField,
        comparisonOperator: current.comparisonOperator, comparisonValue: current.comparisonValue,
        resetValue: current.resetValue ?? undefined, cooldownSeconds: current.cooldownSeconds, conditionTree: current.conditionTree ?? null,
      };
      return services.ruleRepository.update(current.id, { ...request, version: current.version });
    },
    onSuccess: (rule) => {
      queryClient.setQueryData(ruleKeys.detail(rule.id), rule);
      void queryClient.invalidateQueries({ queryKey: ruleKeys.all });
      notifyOwner({
        tone: 'success',
        title: rule.enabled ? 'Automation enabled' : 'Automation disabled',
        message: rule.enabled ? 'Your automation is ready for its next match.' : 'Future matches are paused until you enable it again.',
      });
    },
  });
  if (propertyLoading || rulesQuery.isLoading || schedulesQuery.isLoading) return <OwnerState type="loading" title="Loading automations" message="Finding the routines connected to your property." />;
  if (!houses.length) return <OwnerState type="empty" title="No properties assigned" message="Automations will appear when a property is connected to your account." />;
  if (rulesQuery.error || schedulesQuery.error) return <OwnerState type="error" title="Automations unavailable" message="We couldn't load your routines right now." onRetry={() => { void rulesQuery.refetch(); void schedulesQuery.refetch(); }} />;
  const tabs: Array<{ value: Tab; label: string; count: number }> = [
    { value: 'all', label: 'All Automations', count: rules.length },
    { value: 'active', label: 'Active', count: rules.filter((rule) => rule.enabled).length },
    { value: 'inactive', label: 'Inactive', count: rules.filter((rule) => !rule.enabled).length },
    { value: 'schedules', label: 'Schedules', count: schedules.length },
  ];

  return (
    <div className="grid items-start gap-6 pb-5 min-[1100px]:grid-cols-[minmax(0,1fr)_300px] min-[1500px]:grid-cols-[minmax(0,1fr)_354px] min-[1500px]:gap-9">
      <div className="min-w-0">
        <header>
          <h1 className="flex items-center gap-2 text-[28px] font-semibold leading-9 tracking-[-0.035em] text-[#11152B]">Automations <Sparkles aria-hidden="true" className="h-5 w-5 text-[#8A7CFF]" /></h1>
          <p className="mt-0.5 text-[13px] leading-5 text-[#657198]">Create, manage and monitor smart automations for your property.</p>
        </header>
        <div className="mb-[18px] mt-[22px] flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-h-11 items-center rounded-[13px] border border-[#EBEDF7] bg-white p-1" role="tablist" aria-label="Automation categories">
            {tabs.map((item) => <button key={item.value} type="button" role="tab" aria-selected={tab === item.value} onClick={() => { setTab(item.value); setPage(0); }} className={`flex items-center gap-2 whitespace-nowrap rounded-[9px] px-3 py-2 text-[11px] font-medium min-[1500px]:px-3.5 ${tab === item.value ? 'bg-[#FCFBFF] text-[#5546FF]' : 'text-[#535E82] hover:bg-[#F7F6FD]'}`}>{item.label}<span className={`rounded-full px-1.5 py-0.5 text-[10px] ${tab === item.value ? 'bg-[#F0EEFF] text-[#5A49F9]' : 'bg-[#F4F5FA] text-[#687392]'}`}>{item.count}</span></button>)}
          </div>
          <div className="flex items-center gap-4">
            <div className="flex rounded-[10px] border border-[#E9EBF6] bg-white p-1 shadow-[0_2px_5px_#343B6310]">
              {(['list', 'grid'] as const).map((value) => {
                const Icon = value === 'list' ? List : Grid2X2;
                return <button key={value} type="button" aria-label={`${value === 'list' ? 'List' : 'Grid'} view`} aria-pressed={layout === value} onClick={() => setLayout(value)} className={`rounded-md px-2.5 py-1.5 ${layout === value ? 'bg-[#F9F8FF] text-[#5C49FF]' : 'text-[#7781A1]'}`}><Icon className="h-4 w-4" /></button>;
              })}
            </div>
            <Link href={tab === 'schedules' ? '/schedules/new' : '/automations/new'} className={`${primaryButton} h-11 rounded-[10px] bg-[#5848FF] px-5 shadow-none`}><Plus className="h-4 w-4" />New {tab === 'schedules' ? 'Schedule' : 'Automation'}</Link>
          </div>
        </div>
        {tab === 'schedules' ? <ScheduleDirectory schedules={schedules} /> : <>
          <section aria-label="Automations" className={layout === 'grid' ? 'grid gap-3 md:grid-cols-2' : 'space-y-3'}>
            {pageRules.length ? pageRules.map((rule) => <AutomationRow key={rule.id} rule={rule.id === selectedDetail.data?.id ? selectedDetail.data : rule} selected={rule.id === selectedSummary?.id} grid={layout === 'grid'} onSelect={() => setSelectedId(rule.id)} onToggle={() => updateRule.mutate({ rule, enabled: !rule.enabled })} togglePending={updateRule.isPending && updateRule.variables?.rule.id === rule.id} resolveDevice={resolveDevice} />) : <EmptyAutomationState />}
          </section>
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#7782A3]">
            <p>Showing {visibleRules.length ? currentPage * PAGE_SIZE + 1 : 0} to {Math.min((currentPage + 1) * PAGE_SIZE, visibleRules.length)} of {visibleRules.length} automations</p>
            <nav aria-label="Automation pages" className="flex items-center gap-2">
              <PageButton label="Previous page" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><ChevronLeft className="h-4 w-4" /></PageButton>
              {Array.from({ length: pageCount }, (_, index) => index).filter((index) => Math.abs(index - currentPage) <= 2).map((index) => <PageButton key={index} label={`Page ${index + 1}`} active={index === currentPage} onClick={() => setPage(index)}>{index + 1}</PageButton>)}
              <PageButton label="Next page" disabled={currentPage >= pageCount - 1} onClick={() => setPage(currentPage + 1)}><ChevronRight className="h-4 w-4" /></PageButton>
            </nav>
          </div>
        </>}
      </div>
      <AutomationDetailRail rule={tab === 'schedules' ? undefined : selectedRule} detailLoaded={selectedDetail.isSuccess} detailError={selectedDetail.isError} resolveDevice={resolveDevice} propertyId={selectedPropertyId} />
    </div>
  );
}

function AutomationRow({ rule, selected, grid, onSelect, onToggle, togglePending, resolveDevice }: { rule: Rule; selected: boolean; grid: boolean; onSelect: () => void; onToggle: () => void; togglePending: boolean; resolveDevice: (id: number) => string | undefined }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const conditions = rule.conditionTree === undefined ? 'Select to view conditions' : conditionSummary(rule.conditionTree, resolveDevice);
  return (
    <article className={`relative rounded-[15px] border px-5 py-3 transition min-[1500px]:px-[21px] ${selected ? 'border-[#A398FF] bg-[#F8F7FF]' : 'border-white bg-white hover:border-[#D9D3FF]'} ${grid ? 'min-h-[174px]' : 'min-h-[124px]'}`}>
      <div className="flex gap-4 min-[1500px]:gap-5">
        <button type="button" aria-label={`Select ${rule.name}`} onClick={onSelect} className="shrink-0 self-start rounded-full focus-visible:outline-2 focus-visible:outline-[#6654F5]"><AutomationIcon iconKey={rule.iconKey || rule.sceneIconKey || rule.name} className="h-14 w-14 min-[1500px]:h-16 min-[1500px]:w-16" /></button>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <button type="button" onClick={onSelect} className="min-w-0 text-left focus-visible:outline-2 focus-visible:outline-[#6654F5]"><span className="block truncate text-[13px] font-semibold leading-5 text-[#161C36] min-[1500px]:text-[14px]">{rule.name}</span><span className="mt-1 block line-clamp-1 text-[11px] leading-4 text-[#7B85A5] min-[1500px]:text-[12px]">{rule.description || rule.propertyName}</span></button>
            <div className="shrink-0">
              <div className="flex items-center justify-end gap-4">
                <button type="button" role="switch" aria-checked={rule.enabled} aria-label={`${rule.enabled ? 'Deactivate' : 'Activate'} ${rule.name}`} disabled={togglePending} onClick={onToggle} className={`relative h-6 w-11 rounded-full transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6654F5] disabled:opacity-50 ${rule.enabled ? 'bg-[#5849FF] shadow-[0_2px_6px_#6553FF25]' : 'bg-[#DADDE8]'}`}><span className={`absolute top-[3px] h-[18px] w-[18px] rounded-full bg-white shadow-sm transition ${rule.enabled ? 'left-[23px]' : 'left-[3px]'}`} /></button>
                <div className="relative">
                  <button type="button" aria-label={`More options for ${rule.name}`} aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)} className="rounded-md p-1 text-[#253050] hover:bg-[#EEEBFF]"><MoreVertical className="h-4 w-4" /></button>
                  {menuOpen ? <div className="absolute right-0 top-8 z-10 w-40 rounded-xl border border-[#E7E6F3] bg-white p-1.5 shadow-lg"><Link href={`/automations/${rule.id}`} className="block rounded-lg px-3 py-2 text-xs text-[#4D567A] hover:bg-[#F4F2FF]">View details</Link><Link href={`/automations/${rule.id}/edit`} className="block rounded-lg px-3 py-2 text-xs text-[#4D567A] hover:bg-[#F4F2FF]">Edit automation</Link><Link href={`/automations/history?ruleId=${rule.id}`} className="block rounded-lg px-3 py-2 text-xs text-[#4D567A] hover:bg-[#F4F2FF]">Execution history</Link></div> : null}
                </div>
              </div>
              <div className="mt-2 text-right"><RuleStatusBadge enabled={rule.enabled} /></div>
            </div>
          </div>
          <button type="button" onClick={onSelect} aria-label={`Show ${rule.name} logic`} className={`mt-2 grid w-full gap-2 text-left ${grid ? 'grid-cols-1' : 'grid-cols-3'}`}>
            <LogicMeta icon={rule.triggerType === 'TELEMETRY_THRESHOLD' ? BarChart3 : Clock3} label="Trigger" value={triggerSummary(rule)} />
            <LogicMeta icon={Settings2} label="Condition" value={conditions} separator={!grid} />
            <LogicMeta icon={Zap} label="Action" value={rule.sceneName || 'Linked scene'} separator={!grid} />
          </button>
        </div>
      </div>
    </article>
  );
}
function LogicMeta({ icon: Icon, label, value, separator }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string; separator?: boolean }) {
  return <span className={`flex min-w-0 items-center gap-2.5 ${separator ? 'border-l border-[#ECECF8] pl-3' : ''}`}><Icon className="h-[17px] w-[17px] shrink-0 text-[#818BB0]" /><span className="min-w-0"><span className="block text-[10px] leading-4 text-[#8A91AE]">{label}</span><span className="block truncate text-[11px] leading-[18px] text-[#535F84]" title={value}>{value}</span></span></span>;
}

function AutomationDetailRail({ rule, detailLoaded, detailError, resolveDevice, propertyId }: { rule?: Rule; detailLoaded: boolean; detailError: boolean; resolveDevice: (id: number) => string | undefined; propertyId?: string }) {
  const history = useRuleExecutionHistory({ propertyId, ruleId: rule?.id, page: 0, limit: 1 });
  const lastExecution = history.data?.content[0];
  const conditions = detailError ? 'Conditions unavailable' : !detailLoaded ? 'Loading conditions…' : conditionSummary(rule?.conditionTree ?? null, resolveDevice);
  return (
    <aside className="space-y-4" aria-label="Automation details">
      <section className={`${surface} p-[21px]`}>
        <div className="flex items-center justify-between"><h2 className="text-[13px] font-semibold text-[#161D35]">Automation Details</h2>{rule ? <Link href={`/automations/${rule.id}/edit`} className="flex items-center gap-1.5 text-[11px] font-medium text-[#5B4DFF]"><Pencil className="h-3.5 w-3.5" />Edit</Link> : null}</div>
        {rule ? <>
          <div className="mt-4 flex items-center gap-3.5"><AutomationIcon iconKey={rule.iconKey || rule.sceneIconKey || rule.name} className="h-[68px] w-[68px]" /><div className="min-w-0"><Link href={`/automations/${rule.id}`} className="text-[13px] font-semibold leading-5 text-[#1D233B] hover:text-[#5548EA]">{rule.name}</Link><div className="mt-2"><RuleStatusBadge enabled={rule.enabled} /></div></div></div>
          <p className="mt-4 text-[12px] leading-5 text-[#7883A3]">{rule.description || 'No description provided.'}</p>
          <div className="mt-5 space-y-3">
            <RailRow icon={Clock3} label="Trigger" value={rule.triggerType === 'DEVICE_STATE_CHANGED' ? 'Device state change' : 'Telemetry threshold'} />
            <RailRow icon={PlayCircle} label="Last Run" value={lastExecution ? new Date(lastExecution.triggeredAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : history.isLoading ? 'Loading…' : 'No executions'} />
            <RailRow icon={Clock3} label="Next Run" value="On matching trigger" />
            <RailRow icon={BarChart3} label="Run Count" value={history.data ? String(history.data.totalElements) : 'Not available'} />
            <RailRow icon={CalendarDays} label="Created On" value={dateLabel(rule.createdAt)} />
            <RailRow icon={UserRound} label="Last Modified" value={dateLabel(rule.updatedAt)} />
          </div>
          <div className="mt-5 border-t border-[#EAEDF6] pt-4"><h3 className="text-[13px] font-semibold text-[#20263F]">Logic</h3><div className="relative mt-2.5 space-y-3 before:absolute before:bottom-6 before:left-[18px] before:top-6 before:border-l before:border-dashed before:border-[#DAD4F9]"><RailLogic icon={rule.sourceField} label="Trigger" value={triggerSummary(rule)} /><RailLogic icon="conditions" label="Condition" value={conditions} /><RailLogic icon={rule.sceneIconKey || 'scene'} label="Action" value={`Run ${rule.sceneName || 'linked scene'}`} /></div></div>
        </> : <p className="py-8 text-xs leading-5 text-[#7783A3]">Select an automation to view its details and logic.</p>}
      </section>
      <section className={`${surface} p-[21px]`}>
        <h2 className="text-[13px] font-semibold text-[#161D35]">Creation Shortcuts</h2>
        <div className="mt-3 space-y-2.5"><Shortcut href="/schedules/new" icon={Clock3} title="Schedule" description="Run at a specific time" tone="bg-[#F0EDFF] text-[#654DFF]" /><Shortcut href="/automations/new" icon={Sun} title="When something happens" description="React to changes in your home" tone="bg-[#FFF6E5] text-[#E6A124]" /><Shortcut href="/automations/new?step=2" icon={GitBranch} title="Advanced rules" description="Build custom automations" tone="bg-[#F0EDFF] text-[#654DFF]" /></div>
      </section>
    </aside>
  );
}
function RailRow({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string }) {
  return <div className="flex items-center gap-2.5 text-[11px]"><Icon className="h-4 w-4 shrink-0 text-[#56617F]" /><span className="text-[#828CAB]">{label}</span><span className="ml-auto max-w-[57%] truncate text-right text-[#596587]" title={value}>{value}</span></div>;
}
function RailLogic({ icon, label, value }: { icon: string; label: string; value: string }) {
  return <div className="relative flex items-center gap-3"><AutomationIcon iconKey={icon} className="h-[38px] w-[38px]" /><div className="min-w-0"><p className="text-[10px] text-[#8A92B0]">{label}</p><p className="mt-0.5 line-clamp-2 text-[11px] leading-[18px] text-[#606C92]" title={value}>{value}</p></div></div>;
}
function Shortcut({ href, icon: Icon, title, description, tone }: { href: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }>; title: string; description: string; tone: string }) {
  return <Link href={href} className="flex items-center gap-3 rounded-lg transition hover:bg-[#F8F7FF]"><span className={`flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full ${tone}`}><Icon className="h-5 w-5" strokeWidth={1.6} /></span><span><span className="block text-[11px] font-medium text-[#1C2440]">{title}</span><span className="mt-0.5 block text-[11px] text-[#7B86A6]">{description}</span></span><ChevronRight className="ml-auto h-4 w-4 text-[#667194]" /></Link>;
}
function PageButton({ label, active, disabled, onClick, children }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-label={label} aria-current={active ? 'page' : undefined} disabled={disabled} onClick={onClick} className={`flex h-8 min-w-8 items-center justify-center rounded-lg border border-white px-2 text-xs disabled:opacity-40 ${active ? 'bg-[#EDE9FF] text-[#6651F1]' : 'bg-white text-[#647199] hover:bg-[#F1EEFF]'}`}>{children}</button>;
}
function ScheduleDirectory({ schedules }: { schedules: Array<{ id: string; name: string; sceneName: string; enabled: boolean; localTime: string; recurrenceType: string }> }) {
  return <section className="space-y-3">{schedules.length ? schedules.map((schedule) => <Link key={schedule.id} href={`/schedules/${schedule.id}`} className={`${surface} flex items-center gap-5 p-5 hover:border-[#CFC6FF]`}><AutomationIcon iconKey="schedule" className="h-[64px] w-[64px]" /><span className="flex-1"><span className="block text-sm font-semibold text-[#202944]">{schedule.name}</span><span className="mt-1 block text-xs text-[#7883A1]">{schedule.sceneName}</span><span className="mt-3 flex items-center gap-2 text-[11px] text-[#5E6C90]"><CalendarClock className="h-4 w-4" />{schedule.localTime} · {schedule.recurrenceType.toLowerCase()}</span></span><RuleStatusBadge enabled={schedule.enabled} /><ChevronRight className="h-4 w-4 text-[#858EAA]" /></Link>) : <EmptyAutomationState />}</section>;
}
