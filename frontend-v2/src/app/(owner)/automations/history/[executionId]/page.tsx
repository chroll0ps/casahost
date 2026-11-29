'use client';

import Link from 'next/link';
import { ArrowLeft, ArrowRight, CheckCircle2, GitBranch, Sparkles } from 'lucide-react';
import { use } from 'react';
import { useRuleExecution } from '@/hooks/useRuleExecutions';
import { useRule } from '@/hooks/useRules';
import { useScene } from '@/hooks/useScenes';
import { useSceneExecution } from '@/hooks/useSceneExecutions';
import { OwnerCard, OwnerState } from '@/components/owner/OwnerUI';
import { AutomationHeader, AutomationIcon, RuleStatusBadge, secondaryButton } from '@/components/automations/AutomationUI';

export default function AutomationExecutionDetailPage({ params }: { params: Promise<{ executionId: string }> }) {
  const { executionId } = use(params);
  const executionQuery = useRuleExecution(executionId);
  const execution = executionQuery.data;
  const ruleQuery = useRule(execution?.ruleId ?? '');
  const sceneQuery = useScene(ruleQuery.data?.sceneId ?? '');
  const sceneExecutionQuery = useSceneExecution(execution?.sceneExecutionId ?? '');

  if (executionQuery.isLoading) {
    return <OwnerState type="loading" title="Loading execution" message="Opening the recorded automation run." />;
  }

  if (executionQuery.error || !execution) {
    return <OwnerState type="error" title="Execution unavailable" message="This execution could not be loaded." onRetry={() => void executionQuery.refetch()} />;
  }

  const snapshot = execution.triggerSnapshot ?? {};
  // A successful status alone does not prove a condition evaluated TRUE.
  // Legacy executions can omit condition metadata, so show UNKNOWN instead of inferring it.
  const conditionResult = execution.conditionResult ?? (typeof snapshot.conditionResult === 'string' ? snapshot.conditionResult : undefined);
  const leaves = Array.isArray(snapshot.evaluatedLeaves) ? (snapshot.evaluatedLeaves as Array<Record<string, unknown>>) : [];

  return (
    <div className="space-y-5 pb-10">
      <Link href="/automations/history" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#514AE2] hover:underline"><ArrowLeft className="h-3.5 w-3.5" />Back to execution history</Link>
      <AutomationHeader title="Execution detail" description="A complete, auditable view of this automation run." action={<RuleStatusBadge status={execution.status} />} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          <OwnerCard className="border-[#DCD9FF] bg-[#FCFBFF] p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className={`flex h-12 w-12 items-center justify-center rounded-2xl ${execution.status === 'SUCCESS' ? 'bg-[#EAF9F1] text-[#20A866]' : 'bg-[#FFF7E8] text-[#B66A00]'}`}><CheckCircle2 className="h-6 w-6" /></span>
                <div><h2 className="text-base font-semibold text-[#20233A]">{execution.status === 'SUCCESS' ? 'Execution completed successfully' : execution.failureCode?.replaceAll('_', ' ') || 'Execution recorded'}</h2><p className="mt-1 text-xs text-[#777B91]">{execution.ruleName || 'Automation'} · {new Date(execution.triggeredAt).toLocaleString()}</p></div>
              </div>
              {execution.sceneExecutionId ? <Link href={`/scene-executions/${execution.sceneExecutionId}`} className={secondaryButton}>Open scene execution <ArrowRight className="h-3.5 w-3.5" /></Link> : null}
            </div>
          </OwnerCard>
          <div className="relative space-y-4">
            <div className="absolute bottom-7 left-[29px] top-7 w-px bg-[#D4D1FF]" aria-hidden="true" />
            <TimelineStep number="1" title="Trigger snapshot" description="The committed event that started this run.">
              <div className="grid gap-3 sm:grid-cols-2"><SnapshotRow label="Trigger type" value={execution.triggerType === 'DEVICE_STATE_CHANGED' ? 'Device state changed' : 'Telemetry threshold'} /><SnapshotRow label="Triggered at" value={new Date(execution.triggeredAt).toLocaleString()} /><SnapshotRow label="Source device" value={String(snapshot.sourceDeviceName ?? snapshot.sourceDeviceId ?? 'Committed event')} /><SnapshotRow label="State revision" value={String(snapshot.stateRevision ?? '—')} /><SnapshotRow label="Previous value" value={String(snapshot.previousValue ?? '—')} /><SnapshotRow label="New value" value={String(snapshot.newValue ?? '—')} /></div>
            </TimelineStep>
            <TimelineStep number="2" title="Condition evaluation" description={conditionResult ? `Root result: ${conditionResult}` : 'Condition result UNKNOWN · no condition snapshot was supplied.'}>
              {leaves.length ? <div className="space-y-2">{leaves.map((leaf, index) => <div key={index} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#ECECF4] bg-[#FCFCFF] px-3 py-3"><div className="min-w-0"><p className="text-xs font-semibold text-[#343951]">{String(leaf.field ?? 'Condition')}</p><p className="mt-1 text-[10px] text-[#85899B]">{String(leaf.actualValue ?? 'Unavailable')} {String(leaf.operator ?? '')} {String(leaf.expectedValue ?? '')}</p></div><span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${leaf.result === 'TRUE' ? 'bg-[#EAF9F1] text-[#169652]' : leaf.result === 'FALSE' ? 'bg-[#FFF7E8] text-[#B66A00]' : 'bg-[#EEF4FF] text-[#4F7CF7]'}`}>{String(leaf.result ?? 'UNKNOWN')}</span></div>)}</div> : null}
            </TimelineStep>
            <TimelineStep number="3" title="Scene execution" description={execution.sceneExecutionId ? 'The linked scene was dispatched through the existing execution pipeline.' : 'No linked scene execution was returned for this record.'} last>
              {sceneQuery.data ? <div className="space-y-2"><Link href={`/scenes/${sceneQuery.data.id}`} className="inline-flex items-center gap-2 rounded-xl bg-[#F8F7FF] px-3 py-2 text-xs font-semibold text-[#514AE2]"><Sparkles className="h-3.5 w-3.5" />{sceneExecutionQuery.data?.sceneName || sceneQuery.data.name}<ArrowRight className="h-3 w-3" /></Link>{sceneExecutionQuery.isLoading ? <p className="rounded-xl bg-[#FCFBFF] p-3 text-[11px] text-[#85899B]">Loading recorded action outcomes…</p> : sceneExecutionQuery.data?.actions.length ? <div className="mt-3 divide-y divide-[#ECECF4] rounded-2xl border border-[#ECECF4] bg-white px-3">{sceneExecutionQuery.data.actions.slice().sort((a, b) => a.executionOrder - b.executionOrder).map((action, index) => <div key={action.executionActionId} className="flex items-center gap-3 py-3"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F0EFFF] text-[10px] font-semibold text-[#5B54E8]">{index + 1}</span><AutomationIcon iconKey={action.deviceType || action.deviceDisplayName} className="h-8 w-8 rounded-xl" /><div className="min-w-0 flex-1"><p className="truncate text-[11px] font-semibold text-[#343951]">{action.deviceDisplayName || 'Device'}</p><p className="mt-0.5 text-[10px] text-[#85899B]">{action.capabilityCode.replaceAll('_', ' ').toLowerCase()}</p></div><span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${action.status === 'SUCCESS' ? 'bg-[#EAF9F1] text-[#169652]' : action.status === 'FAILED' || action.status === 'TIMEOUT' ? 'bg-[#FFF0F0] text-[#D34040]' : 'bg-[#FFF7E8] text-[#B66A00]'}`}>{action.status.toLowerCase()}</span></div>)}</div> : <p className="rounded-xl bg-[#FCFBFF] p-3 text-[11px] text-[#85899B]">No recorded action details were returned.</p>}</div> : null}
            </TimelineStep>
          </div>
        </div>
        <aside className="space-y-4">
          <OwnerCard className="p-5"><h2 className="text-sm font-semibold text-[#20233A]">Execution information</h2><div className="mt-5 space-y-4"><SnapshotRow label="Automation" value={execution.ruleName || execution.ruleId} /><SnapshotRow label="Status" value={<RuleStatusBadge status={execution.status} />} /><SnapshotRow label="Property" value={execution.propertyName || execution.propertyId} /><SnapshotRow label="Run ID" value={execution.id} /><SnapshotRow label="Scene status" value={sceneExecutionQuery.data?.status || (execution.sceneExecutionId ? 'Loading…' : 'Not dispatched')} /><SnapshotRow label="Failure" value={execution.failureCode?.replaceAll('_', ' ') || 'None'} /></div></OwnerCard>
          <OwnerCard className="p-5"><div className="flex items-center gap-2"><GitBranch className="h-4 w-4 text-[#5B54E8]" /><h2 className="text-sm font-semibold text-[#20233A]">Causal chain</h2></div><p className="mt-3 text-xs leading-5 text-[#777B91]">{String(snapshot.causalChainId ?? 'Internal provenance is not exposed for this run.')}</p><div className="mt-4 rounded-2xl bg-[#F8F7FF] p-3 text-[11px] text-[#777B91]">Automation depth: <strong className="text-[#343951]">{String(snapshot.automationDepth ?? '—')}</strong></div></OwnerCard>
          <OwnerCard className="p-5"><h2 className="text-sm font-semibold text-[#20233A]">Related links</h2><div className="mt-4 grid gap-2"><Link href={`/automations/${execution.ruleId}`} className="flex items-center justify-between rounded-xl bg-[#F8F7FF] px-3 py-2 text-xs font-semibold text-[#514AE2]">Automation <ArrowRight className="h-3.5 w-3.5" /></Link>{sceneQuery.data ? <Link href={`/scenes/${sceneQuery.data.id}`} className="flex items-center justify-between rounded-xl bg-[#F8F7FF] px-3 py-2 text-xs font-semibold text-[#514AE2]">Scene <ArrowRight className="h-3.5 w-3.5" /></Link> : null}</div></OwnerCard>
        </aside>
      </div>
    </div>
  );
}

function TimelineStep({ number, title, description, children, last = false }: { number: string; title: string; description: string; children: React.ReactNode; last?: boolean }) {
  return <article className={`relative flex items-start gap-4 rounded-[22px] border border-[#E7E6F3] bg-white p-5 ${last ? '' : ''}`}><span className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold ring-4 ring-white ${last ? 'bg-[#EAF9F1] text-[#169652]' : 'bg-[#5B54E8] text-white'}`}>{number}</span><div className="min-w-0 flex-1"><h2 className="text-base font-semibold text-[#20233A]">{title}</h2><p className="mt-1 text-xs text-[#777B91]">{description}</p><div className="mt-4 rounded-2xl bg-[#FCFBFF] p-4">{children}</div></div></article>;
}

function SnapshotRow({ label, value }: { label: string; value: React.ReactNode }) { return <div className="flex items-start justify-between gap-3 text-xs"><span className="text-[#85899B]">{label}</span><span className="max-w-[190px] text-right font-semibold text-[#41465C]">{value}</span></div>; }
