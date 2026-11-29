'use client';

import Link from 'next/link';
import { ArrowRight, CalendarDays } from 'lucide-react';
import { SceneExecutionSummary } from '@/types/scene-execution';
import { SceneIcon, SceneStatusBadge } from './SceneStatusBadge';

export function formatSceneDate(value?: string | null): string {
  if (!value) return 'Not started';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date);
}

export function SceneHistoryItem({ execution }: { execution: SceneExecutionSummary }) {
  return <article className="scene-history-item flex flex-wrap items-center gap-4 rounded-[18px] border border-[#E9E9F2] bg-white p-4 shadow-[0_6px_24px_rgba(54,56,104,0.025)]"><SceneIcon iconKey={execution.sceneName} className="h-10 w-10 text-xl" /><div className="min-w-[180px] flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold text-[#14162A]">{execution.sceneName}</h3></div><p className="mt-1 flex items-center gap-1.5 text-[11px] text-[#777B91]"><CalendarDays className="h-3.5 w-3.5" />{formatSceneDate(execution.startedAt ?? execution.completedAt)} {execution.requestedByDisplayName ? `· ${execution.requestedByDisplayName}` : ''}</p></div><div className="flex items-center gap-4 text-center"><div><p className="text-sm font-semibold text-[#14162A]">{execution.completedActions}/{execution.totalActions}</p><p className="text-[10px] text-[#85899B]">steps ready</p></div><div><p className={`text-[10px] font-semibold ${execution.failedActions ? 'text-[#C57900]' : 'text-[#169652]'}`}>{execution.failedActions ? 'Needs attention' : 'All set'}</p><p className="text-[10px] text-[#85899B]">Your home</p></div><SceneStatusBadge status={execution.status} compact /></div><Link href={`/scene-executions/${execution.executionId}`} className="inline-flex items-center gap-1 rounded-xl border border-[#DAD8FE] px-3 py-2 text-[11px] font-semibold text-[#514AE2] hover:bg-[#F6F5FF]">View details <ArrowRight className="h-3 w-3" /></Link></article>;
}

export function HistorySkeleton() { return <div className="space-y-2" aria-label="Loading recent activity">{[1, 2, 3].map((value) => <div key={value} className="h-[76px] animate-pulse rounded-[18px] bg-[#ECECF5]" />)}</div>; }

export function Counter({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: React.ReactNode }) { return <div className="flex items-center gap-2.5"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F0EFFF] text-[#5B54E8]"><Icon className="h-4 w-4" /></span><div><p className="text-lg font-semibold text-[#14162A]">{value}</p><p className="text-[10px] text-[#777B91]">{label}</p></div></div>; }
