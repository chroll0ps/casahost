'use client';

import Link from 'next/link';
import { ArrowRight, CalendarClock, Layers3 } from 'lucide-react';
import { OwnerCard, PropertyImage } from '@/components/owner/OwnerUI';
import { SceneIcon } from '@/components/scenes/SceneStatusBadge';
import { Schedule } from '@/types/schedule';
import { scenePresentationImage } from '@/components/scenes/scenePresentation';
import { formatTime, recurrenceLabel } from './scheduleUtils';
import { ScheduleStatusBadge } from './ScheduleStatusBadge';
import { ScheduleToggle } from './ScheduleToggle';
import { useAuthStore } from '@/lib/stores/useAuthStore';

export function ScheduleCard({ schedule }: { schedule: Schedule }) {
  const role = useAuthStore((state) => state.user?.role);
  const canManage = role !== 'authorized_member' && role !== 'guest';
  const image = scenePresentationImage({ id: schedule.sceneId, name: schedule.sceneName || schedule.name, iconKey: schedule.sceneIconKey ?? schedule.iconKey });
  return <OwnerCard className="group overflow-hidden p-0 transition duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_40px_rgba(81,74,226,0.1)]"><div className="flex items-start justify-between gap-2 px-3.5 py-3"><div className="flex min-w-0 items-center gap-2.5"><SceneIcon iconKey={schedule.sceneIconKey ?? schedule.iconKey ?? schedule.name} className="h-9 w-9 rounded-xl text-lg" /><div className="min-w-0"><h3 className="truncate text-[12px] font-semibold text-[#14162A]">{schedule.name}</h3><p className="mt-0.5 truncate text-[10px] text-[#777B91]">{schedule.sceneName || 'Linked scene unavailable'}</p></div></div><ScheduleStatusBadge enabled={schedule.enabled} compact /></div><div className="grid grid-cols-2 gap-x-3 gap-y-2 px-3.5 pb-2.5 text-[10px] text-[#697087]"><div className="flex items-center gap-1.5"><CalendarClock className="h-3.5 w-3.5 text-[#8B86EF]" /><span>{formatTime(schedule.localTime)}</span></div><span className="truncate text-right">{recurrenceLabel(schedule.recurrenceType, schedule.daysOfWeek)}</span><div className="flex items-center gap-1.5"><Layers3 className="h-3.5 w-3.5 text-[#8B86EF]" /><span>{schedule.sceneActionCount} {schedule.sceneActionCount === 1 ? 'action' : 'actions'}</span></div><span className="truncate text-right">{schedule.propertyName || 'Property unavailable'}</span></div><div className="relative mx-3 h-[72px] overflow-hidden rounded-xl bg-[#F3F2FC]"><PropertyImage src={image} alt="" className="transition duration-500 group-hover:scale-[1.04]" /><div className="absolute inset-0 bg-gradient-to-t from-[#222047]/28 via-transparent to-transparent" /><div className="absolute bottom-2 right-2 rounded-xl bg-white/95 p-1.5 shadow-[0_4px_12px_rgba(30,27,75,0.18)]">{canManage ? <ScheduleToggle schedule={schedule} compact /> : <span className="px-1 text-[9px] font-medium text-[#85899B]">View only</span>}</div></div><div className="flex items-center justify-between gap-3 px-3.5 py-2.5"><Link href={`/schedules/${schedule.id}`} className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#514AE2] hover:underline">View schedule <ArrowRight className="h-3 w-3" /></Link><span className="max-w-[52%] truncate text-right text-[9px] text-[#9396A6]">{schedule.enabled ? schedule.nextRunAt ? 'Next run scheduled' : 'Enabled · no future run' : 'Paused'}</span></div></OwnerCard>;
}
