'use client';

import Link from 'next/link';
import { ArrowRight, CheckCircle2, Layers3, Loader2, MoreHorizontal, Play, Settings2, XCircle } from 'lucide-react';
import { SceneSummary } from '@/types/scene';
import { SceneExecutionStatus } from '@/types/scene-execution';
import { SceneIcon, SceneStatusBadge } from './SceneStatusBadge';
import { OwnerCard, PropertyImage } from '@/components/owner/OwnerUI';
import { scenePresentationImage } from './scenePresentation';

type SceneExecutionState = {
  executionId: string;
  status: SceneExecutionStatus;
  completedActions: number;
  totalActions: number;
  failedActions?: number;
};

export function SceneCard({ scene, onExecute, executing = false, execution, canManage = true }: { scene: SceneSummary; onExecute?: (scene: SceneSummary) => void; executing?: boolean; execution?: SceneExecutionState; canManage?: boolean }) {
  const isRunning = executing || execution?.status === 'PENDING' || execution?.status === 'RUNNING';
  const isSuccess = execution?.status === 'SUCCESS';
  const isFailure = execution?.status === 'FAILED' || execution?.status === 'PARTIAL_FAILURE';
  return <OwnerCard className="group flex min-h-[184px] flex-col overflow-hidden p-0 transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_40px_rgba(81,74,226,0.10)]">
    <div className="flex items-start justify-between gap-2 px-3.5 py-3"><div className="flex min-w-0 items-center gap-2.5"><SceneIcon iconKey={scene.iconKey} className="h-9 w-9 rounded-xl text-lg" /><div className="min-w-0"><h3 className="truncate text-[12px] font-semibold text-[#14162A]">{scene.name}</h3><p className="mt-0.5 truncate text-[10px] text-[#777B91]">{scene.description || 'No description provided.'}</p></div></div><SceneStatusBadge status={scene.active ? 'ACTIVE' : 'INACTIVE'} compact /></div>
    <div className="relative mx-3 flex h-[78px] overflow-hidden rounded-xl bg-[#F3F2FC]"><PropertyImage src={scenePresentationImage(scene)} alt="" className="transition-transform duration-500 group-hover:scale-[1.04]" /><div className="absolute inset-0 bg-gradient-to-t from-[#222047]/30 via-transparent to-transparent" />{isRunning ? <div className="absolute inset-x-0 bottom-0 h-1 overflow-hidden bg-white/30"><span className="block h-full w-full animate-pulse rounded-full bg-white" /></div> : null}</div>
    <div className="flex min-h-[50px] items-center justify-between gap-2 px-3.5 py-2.5"><div className="min-w-0">{isRunning ? <p className="flex items-center gap-1.5 text-[10px] font-semibold text-[#514AE2]" role="status"><Loader2 className="h-3.5 w-3.5 animate-spin" />Making it happen<span className="sr-only"> for {scene.name}</span></p> : isSuccess ? <p className="flex items-center gap-1.5 text-[10px] font-semibold text-[#169652]" role="status"><CheckCircle2 className="h-3.5 w-3.5" />Ready to enjoy</p> : isFailure ? <p className="flex items-center gap-1.5 text-[10px] font-semibold text-[#D34040]" role="status"><XCircle className="h-3.5 w-3.5" />Could not complete</p> : <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-[#777B91]"><Layers3 className="h-3.5 w-3.5 text-[#817AFF]" />{scene.enabledActionCount} {scene.enabledActionCount === 1 ? 'action' : 'actions'}</span>}{execution && isRunning ? <p className="mt-0.5 text-[9px] text-[#85899B]">{execution.completedActions} of {execution.totalActions} ready</p> : null}</div><div className="flex items-center gap-1.5"><Link aria-label={`View details for ${scene.name}`} href={`/scenes/${scene.id}`} className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#ECECF3] text-[#777B91] hover:border-[#D5D2FF] hover:text-[#5B54E8]"><ArrowRight className="h-3.5 w-3.5" /></Link>{canManage ? <Link aria-label={`Edit ${scene.name}`} href={`/scenes/${scene.id}/edit`} className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#E4E3FC] text-[#6C65E9] hover:bg-[#F2F1FF]"><Settings2 className="h-3.5 w-3.5" /></Link> : null}{onExecute ? <button type="button" aria-label={`${isRunning ? 'Scene is running' : 'Run'} ${scene.name}`} disabled={!scene.active || isRunning} onClick={() => onExecute(scene)} className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#5B54E8] shadow-[0_4px_14px_rgba(46,43,105,0.18)] ring-1 ring-[#E5E3FD] transition hover:bg-[#5B54E8] hover:text-white disabled:cursor-not-allowed disabled:opacity-50">{isRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 fill-current" />}</button> : <Link aria-label={`More options for ${scene.name}`} href={`/scenes/${scene.id}`} className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#E4E3FC] text-[#6C65E9]"><MoreHorizontal className="h-4 w-4" /></Link>}</div></div>
  </OwnerCard>;
}
