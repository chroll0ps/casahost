'use client';

import { Check, Pause } from 'lucide-react';
import { cn } from '@/lib/utils';

export function ScheduleStatusBadge({ enabled, compact = false }: { enabled: boolean; compact?: boolean }) {
  return <span className={cn('inline-flex items-center gap-1.5 rounded-full font-semibold', compact ? 'px-2 py-1 text-[10px]' : 'px-2.5 py-1.5 text-[11px]', enabled ? 'bg-[#EAF9F1] text-[#168E4D]' : 'bg-[#F1F1F6] text-[#6C7084]')}><span className={cn('flex h-3.5 w-3.5 items-center justify-center rounded-full', enabled ? 'bg-[#20B15A]/15' : 'bg-[#9296A7]/15')}><>{enabled ? <Check className={cn(compact ? 'h-2.5 w-2.5' : 'h-3 w-3')} /> : <Pause className={cn(compact ? 'h-2.5 w-2.5' : 'h-3 w-3')} />}</></span>{enabled ? 'Enabled' : 'Paused'}</span>;
}

