'use client';

import Link from 'next/link';
import { Check, CheckCircle2, Clock3, Droplets, Flame, GitBranch, History, Leaf, Lightbulb, MoonStar, PanelsTopLeft, Plus, Snowflake, Sparkles, Sun, Thermometer, Zap } from 'lucide-react';
import type { ConditionNode, Rule, RuleExecution, RuleExecutionStatus } from '@/types/rule';
import { conditionSummary, operatorLabel } from '@/lib/automations/conditionTree';
import { OwnerCard } from '@/components/owner/OwnerUI';
import { cn } from '@/lib/utils';

export const primaryButton = 'inline-flex items-center justify-center gap-2 rounded-xl bg-[#5B54E8] px-4 py-2.5 text-xs font-semibold text-white shadow-[0_8px_20px_rgba(91,84,232,0.18)] transition hover:bg-[#4E47D7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B54E8] disabled:cursor-not-allowed disabled:opacity-50';
export const secondaryButton = 'inline-flex items-center justify-center gap-2 rounded-xl border border-[#DFDFFC] bg-white px-4 py-2.5 text-xs font-semibold text-[#514AE2] transition hover:bg-[#F8F7FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B54E8] disabled:cursor-not-allowed disabled:opacity-50';
export const inputClass = 'w-full rounded-xl border border-[#E5E6F0] bg-white px-3 py-2.5 text-xs text-[#30344B] outline-none transition placeholder:text-[#9B9DB0] focus:border-[#918BFF] focus:ring-2 focus:ring-[#EAE8FF] disabled:bg-[#F7F7FB]';

export function AutomationHeader({ title, description, backHref, action }: { title: string; description?: string; backHref?: string; action?: React.ReactNode }) {
  return <div className="flex flex-wrap items-end justify-between gap-4"><div>{backHref ? <Link href={backHref} className="mb-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#514AE2] hover:underline">← Back to automations</Link> : null}<h1 className="text-[28px] font-semibold tracking-[-0.05em] text-[#14162A]">{title}</h1>{description ? <p className="mt-1 max-w-2xl text-sm leading-6 text-[#777B91]">{description}</p> : null}</div>{action ? <div className="flex flex-wrap items-center gap-2">{action}</div> : null}</div>;
}

export function AutomationIcon({ iconKey, className }: { iconKey?: string | null; className?: string }) {
  const icon = (iconKey ?? '').toLowerCase();
  const semantic = icon.includes('temperature') || icon.includes('thermometer') ? { Icon: Thermometer, tone: 'bg-[#EEEBFF] text-[#7360D9]' }
    : icon.includes('humid') || icon.includes('droplet') ? { Icon: Droplets, tone: 'bg-[#EAF4FF] text-[#449AE1]' }
      : icon.includes('gas') || icon.includes('flame') ? { Icon: Flame, tone: 'bg-[#FFF2E6] text-[#ED9B35]' }
        : icon.includes('curtain') ? { Icon: PanelsTopLeft, tone: 'bg-[#F0E9FF] text-[#843FE4]' }
          : icon.includes('climate') || icon.includes('hvac') || icon.includes('cool') || icon === 'ac' ? { Icon: Snowflake, tone: 'bg-[#EAF4FF] text-[#3299ED]' }
            : icon.includes('light') || icon.includes('bulb') ? { Icon: Lightbulb, tone: 'bg-[#FFF6E8] text-[#E7A42E]' }
              : icon.includes('night') || icon.includes('moon') ? { Icon: MoonStar, tone: 'bg-[#F1EAFF] text-[#864AE4]' }
                : icon.includes('energy') || icon.includes('leaf') || icon.includes('away') ? { Icon: Leaf, tone: 'bg-[#E8F8F0] text-[#29A97C]' }
                  : icon.includes('morning') || icon.includes('sun') ? { Icon: Sun, tone: 'bg-[#FFF6E8] text-[#F5A329]' }
                    : icon.includes('schedule') || icon.includes('clock') ? { Icon: Clock3, tone: 'bg-[#F0EFFF] text-[#5B54E8]' }
                      : { Icon: GitBranch, tone: 'bg-[#F0EFFF] text-[#5B54E8]' };
  const Icon = semantic.Icon;
  return <span className={cn('flex h-12 w-12 shrink-0 items-center justify-center rounded-full', semantic.tone, className)}><Icon aria-hidden="true" className="h-[48%] w-[48%]" strokeWidth={1.7} /></span>;
}

export function RuleStatusBadge({ enabled, status }: { enabled?: boolean; status?: RuleExecutionStatus }) {
  if (status) {
    const success = status === 'SUCCESS'; const skipped = status === 'SKIPPED'; const failed = status === 'FAILED';
    const tone = success ? 'bg-[#EAF9F1] text-[#169652]' : skipped ? 'bg-[#FFF7E8] text-[#B66A00]' : failed ? 'bg-[#FFF0F0] text-[#D34040]' : 'bg-[#EEF4FF] text-[#4F7CF7]';
    return <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold', tone)}><span className="h-1.5 w-1.5 rounded-full bg-current" />{status.charAt(0) + status.slice(1).toLowerCase()}</span>;
  }
  return <span className={cn('inline-flex items-center gap-1.5 text-[11px] font-medium', enabled ? 'text-[#169652]' : 'text-[#85899B]')}><span className={cn('h-2 w-2 rounded-full', enabled ? 'bg-[#20B15A]' : 'bg-[#BABDCA]')} />{enabled ? 'Active' : 'Inactive'}</span>;
}

export function RuleSummary({ rule, deviceName, showConditions = true }: { rule: Rule; deviceName?: string; showConditions?: boolean }) {
  const triggerLabel = rule.triggerType === 'DEVICE_STATE_CHANGED' ? 'Device state' : 'Telemetry threshold';
  const trigger = `${deviceName ?? rule.sourceDeviceName ?? 'Source device'} · ${rule.sourceField} ${operatorLabel(rule.comparisonOperator).toLowerCase()} ${String(rule.comparisonValue)}`;
  return <div className="min-w-0"><div className="flex items-start gap-3"><AutomationIcon iconKey={rule.iconKey ?? rule.sceneIconKey} /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="truncate text-sm font-semibold text-[#20233A]">{rule.name}</h3><RuleStatusBadge enabled={rule.enabled} /></div><p className="mt-1 line-clamp-1 text-xs text-[#777B91]">{rule.description || 'A considered routine for your home.'}</p></div></div><div className="mt-4 grid gap-3 border-t border-[#F0F0F5] pt-3 sm:grid-cols-3"><div><p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-[#999CAF]">Trigger</p><p className="mt-1 truncate text-[11px] font-medium text-[#50566F]" title={trigger}>{triggerLabel} · {trigger}</p></div><div><p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-[#999CAF]">Condition</p><p className="mt-1 truncate text-[11px] font-medium text-[#50566F]" title={conditionSummary(rule.conditionTree ?? null, () => deviceName ?? rule.sourceDeviceName ?? 'Device')}>{showConditions ? conditionSummary(rule.conditionTree ?? null, () => deviceName ?? rule.sourceDeviceName ?? 'Device') : 'Optional gate'}</p></div><div><p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-[#999CAF]">Action</p><p className="mt-1 truncate text-[11px] font-medium text-[#50566F]">Run {rule.sceneName || 'linked scene'}</p></div></div></div>;
}

export function MetricCard({ icon: Icon, label, value, detail, tone = 'indigo' }: { icon: React.ComponentType<{ className?: string }>; label: string; value: React.ReactNode; detail?: string; tone?: 'indigo' | 'green' | 'orange' | 'blue' }) {
  const tones = { indigo: 'bg-[#F0EFFF] text-[#5B54E8]', green: 'bg-[#EAF9F1] text-[#20A866]', orange: 'bg-[#FFF4E9] text-[#D97706]', blue: 'bg-[#EEF4FF] text-[#4F7CF7]' };
  return <div className="rounded-2xl border border-[#ECECF4] bg-white p-4"><div className="flex items-center gap-3"><span className={cn('flex h-10 w-10 items-center justify-center rounded-2xl', tones[tone])}><Icon className="h-5 w-5" /></span><div><p className="text-[10px] text-[#85899B]">{label}</p><p className="mt-0.5 text-xl font-semibold tracking-tight text-[#171A2D]">{value}</p></div></div>{detail ? <p className="mt-3 text-[10px] text-[#85899B]">{detail}</p> : null}</div>;
}

export function AutomationSteps({ step }: { step: 1 | 2 | 3 | 4 }) {
  const steps = ['Trigger', 'Conditions', 'Actions', 'Review'];
  return (
    <nav aria-label="Automation setup progress" className="flex w-full items-center px-1 py-2 sm:px-4">
      {steps.map((label, index) => {
        const active = index + 1 === step;
        const complete = index + 1 < step;
        return (
          <div key={label} className={cn('flex min-w-0 items-center', index < 3 ? 'flex-1' : 'shrink-0')} aria-current={active ? 'step' : undefined}>
            <div className="flex min-w-0 items-center gap-2.5">
              <span className={cn('flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full text-sm font-semibold ring-[3px] ring-white', active ? 'bg-[#5143F7] text-white ring-[#DDDAFF]' : complete ? 'bg-[#E9E6FF] text-[#5B4AF2]' : 'bg-[#DEE1ED] text-[#59617F]')}>
                {complete ? <Check className="h-5 w-5" /> : index + 1}
              </span>
              <span className={cn('block whitespace-nowrap text-[12px] font-medium sm:text-[13px]', active ? 'text-[#5143F7]' : 'text-[#525D80]')}>{index + 1}. {label}</span>
            </div>
            {index < 3 ? <span className="mx-2 h-px min-w-3 flex-1 bg-[#DDE0EE] sm:mx-5" aria-hidden="true" /> : null}
          </div>
        );
      })}
    </nav>
  );
}

export function EmptyAutomationState({ history = false }: { history?: boolean }) {
  return <OwnerCard className="p-10 text-center"><span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F0EFFF] text-[#5B54E8]">{history ? <History className="h-6 w-6" /> : <Sparkles className="h-6 w-6" />}</span><h2 className="mt-4 text-base font-semibold text-[#14162A]">{history ? 'No executions yet' : 'No automations yet'}</h2><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#777B91]">{history ? 'When a rule or schedule runs, its outcome will appear here.' : 'Create your first automation to let a saved scene happen at just the right moment.'}</p>{!history ? <Link href="/automations/new" className={`${primaryButton} mt-5`}>Create automation <Plus className="h-4 w-4" /></Link> : null}</OwnerCard>;
}

export function ConditionPill({ node, resolveDevice }: { node: ConditionNode; resolveDevice?: (id: number) => string }) {
  return <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-[#F3F1FF] px-2.5 py-1 text-[10px] font-semibold text-[#514AE2]">{node.type === 'PREDICATE' ? conditionSummary(node, resolveDevice) : node.type}</span>;
}

export function ExecutionResult({ execution }: { execution: RuleExecution }) {
  const statusCopy = execution.status === 'SKIPPED' ? execution.failureCode?.replaceAll('_', ' ').toLowerCase() || 'Conditions were not met' : execution.status === 'SUCCESS' ? 'Scene completed successfully' : execution.failureMessage || 'Execution is in progress';
  return <div className="flex items-start gap-3"><span className={cn('mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', execution.status === 'SUCCESS' ? 'bg-[#EAF9F1] text-[#169652]' : execution.status === 'SKIPPED' ? 'bg-[#FFF7E8] text-[#B66A00]' : 'bg-[#EEF4FF] text-[#4F7CF7]')}><CheckCircle2 className="h-4 w-4" /></span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold text-[#20233A]">{execution.ruleName || 'Automation execution'}</p><RuleStatusBadge status={execution.status} /></div><p className="mt-1 text-[11px] text-[#777B91]">{statusCopy}</p><p className="mt-1 text-[10px] text-[#9A9DB0]">{new Date(execution.triggeredAt).toLocaleString()}</p></div></div>;
}

export function RailStat({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: React.ReactNode }) { return <div className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F0EFFF] text-[#5B54E8]"><Icon className="h-4 w-4" /></span><div className="min-w-0"><p className="text-[10px] text-[#85899B]">{label}</p><p className="truncate text-xs font-semibold text-[#343951]">{value}</p></div></div>; }
