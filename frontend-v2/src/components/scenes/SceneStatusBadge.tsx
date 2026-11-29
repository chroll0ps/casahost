'use client';

import { Check, CircleAlert, Clock3, Loader2, Minus, Play, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SceneActionStatus, SceneExecutionStatus } from '@/types/scene-execution';

type Status = SceneExecutionStatus | SceneActionStatus | 'ACTIVE' | 'INACTIVE';

const labels: Record<string, string> = {
  PENDING: 'Getting ready', RUNNING: 'In progress', SUCCESS: 'Complete', FAILED: 'Needs attention', PARTIAL_FAILURE: 'Almost there',
  REJECTED: 'Not completed', TIMEOUT: 'Taking longer', SKIPPED: 'Not needed', ACTIVE: 'Active', INACTIVE: 'Inactive',
};

export function SceneStatusBadge({ status, compact = false }: { status: Status; compact?: boolean }) {
  const Icon = status === 'SUCCESS' || status === 'ACTIVE' ? Check : status === 'FAILED' || status === 'REJECTED' || status === 'TIMEOUT' ? X : status === 'RUNNING' ? Loader2 : status === 'SKIPPED' || status === 'INACTIVE' ? Minus : status === 'PARTIAL_FAILURE' ? CircleAlert : Clock3;
  const tone = status === 'SUCCESS' || status === 'ACTIVE' ? 'bg-[#EAF9F1] text-[#169652]' : status === 'FAILED' || status === 'REJECTED' || status === 'TIMEOUT' ? 'bg-[#FFF0F0] text-[#D34040]' : status === 'RUNNING' ? 'bg-[#EEEFFF] text-[#514AE2]' : status === 'PARTIAL_FAILURE' ? 'bg-[#FFF7E9] text-[#C57900]' : 'bg-[#F4F4F8] text-[#6F748B]';
  return <span className={cn('inline-flex items-center gap-1.5 rounded-full font-semibold', compact ? 'px-2 py-1 text-[10px]' : 'px-2.5 py-1.5 text-[11px]', tone)}><Icon className={cn('shrink-0', compact ? 'h-3 w-3' : 'h-3.5 w-3.5', status === 'RUNNING' && 'animate-spin')} aria-hidden="true" /><span>{labels[status] ?? status}</span></span>;
}

export function SceneIcon({ iconKey, className }: { iconKey?: string | null; className?: string }) {
  const glyph = (iconKey ?? 'sparkles').toLowerCase();
  const symbol = glyph.includes('night') || glyph.includes('sleep') ? '☾' : glyph.includes('morning') || glyph.includes('sun') ? '☼' : glyph.includes('relax') ? '◒' : glyph.includes('away') ? '⌂' : glyph.includes('movie') ? '▣' : '✦';
  return <span aria-hidden="true" className={cn('flex h-11 w-11 items-center justify-center rounded-2xl bg-[#F0EFFF] text-2xl font-light leading-none text-[#514AE2]', className)}>{symbol}</span>;
}
