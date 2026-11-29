'use client';

import { CalendarClock, CheckCircle2, Clock3, Globe2, Layers3, MapPin } from 'lucide-react';
import { House } from '@/types/domain';
import { Schedule, ScheduleRecurrenceType } from '@/types/schedule';
import { SceneSummary } from '@/types/scene';
import { OwnerCard, PropertyImage } from '@/components/owner/OwnerUI';
import { ScheduleFormState } from './ScheduleForm';
import { formatDateOnly, formatTime, recurrenceLabel } from './scheduleUtils';

export function ScheduleSummary({ state, houses, initialSchedule, title = 'Schedule Summary' }: { state?: ScheduleFormState; houses: House[]; initialSchedule?: Schedule; title?: string }) {
  const values = state?.values;
  const property = values?.propertyId ? houses.find((house) => house.id === values.propertyId) : undefined;
  const scene = values?.sceneId ? state?.scenes.find((item) => item.id === values.sceneId) : undefined;
  const propertyName = property?.name ?? initialSchedule?.propertyName ?? 'Not selected';
  const sceneName = scene?.name ?? initialSchedule?.sceneName ?? 'Not selected';
  const recurrence = values ? recurrenceLabel(values.recurrenceType, values.daysOfWeek) : initialSchedule ? recurrenceLabel(initialSchedule.recurrenceType, initialSchedule.daysOfWeek) : 'Not selected';
  const timezone = values?.timezone || initialSchedule?.timezone || 'Not selected';
  const startDate = values?.startDate ? formatDateOnly(values.startDate) : initialSchedule ? formatDateOnly(initialSchedule.startDate) : 'Not selected';
  const time = values?.localTime ? formatTime(values.localTime) : initialSchedule ? formatTime(initialSchedule.localTime) : 'Not selected';
  const enabled = values?.enabled ?? initialSchedule?.enabled;

  return <OwnerCard className="p-5"><div className="flex items-center justify-between gap-3"><h2 className="text-sm font-semibold text-[#14162A]">{title}</h2><span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F0EFFF] text-[#5B54E8]"><CalendarClock className="h-4 w-4" /></span></div><dl className="mt-5 space-y-3.5"><SummaryRow icon={Layers3} label="Schedule name" value={values?.name || initialSchedule?.name || 'Not entered'} /><SummaryRow icon={Layers3} label="Linked scene" value={sceneName} /><SummaryRow icon={MapPin} label="Property" value={propertyName} /><SummaryRow icon={Globe2} label="Timezone" value={timezone} /><SummaryRow icon={CalendarClock} label="Start" value={`${startDate}${time !== 'Not set' && time !== 'Not selected' ? ` · ${time}` : ''}`} /><SummaryRow icon={Clock3} label="Recurrence" value={recurrence} /><SummaryRow icon={CheckCircle2} label="Status" value={enabled === undefined ? 'Not selected' : enabled ? 'Enabled' : 'Paused'} valueTone={enabled === false ? 'text-[#6C7084]' : enabled ? 'text-[#168E4D]' : 'text-[#85899B]'} /></dl><p className="mt-5 text-[10px] leading-4 text-[#85899B]">This summary reflects the current form selections. Your home calculates the next eligible occurrence after saving.</p></OwnerCard>;
}

function SummaryRow({ icon: Icon, label, value, valueTone = 'text-[#41465C]' }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string; valueTone?: string }) {
  return <div className="flex items-start justify-between gap-4 text-xs"><dt className="flex min-w-0 items-center gap-2 text-[#777B91]"><Icon className="h-3.5 w-3.5 shrink-0 text-[#8B86EF]" />{label}</dt><dd className={`max-w-[58%] text-right font-medium ${valueTone}`}>{value}</dd></div>;
}

export function ScheduleScenePreview({ scene, schedule }: { scene?: SceneSummary; schedule?: Schedule }) {
  const sceneName = scene?.name ?? schedule?.sceneName;
  if (!sceneName) return <OwnerCard className="p-5"><h2 className="text-sm font-semibold text-[#14162A]">Linked Scene</h2><div className="mt-4 rounded-2xl bg-[#F8F8FD] px-4 py-5 text-center text-xs leading-5 text-[#85899B]">Choose an active scene to preview the linked automation.</div></OwnerCard>;
  return <OwnerCard className="p-5"><div className="flex items-center justify-between gap-3"><h2 className="text-sm font-semibold text-[#14162A]">Linked Scene</h2><Layers3 className="h-4 w-4 text-[#8B86EF]" /></div><div className="mt-4 flex items-center gap-3 rounded-2xl border border-[#ECECF3] bg-[#FCFCFE] p-3"><PropertyImage src={sceneImage(scene ?? { id: schedule?.sceneId ?? '', name: sceneName, iconKey: schedule?.sceneIconKey })} alt="" className="h-14 w-20 rounded-xl object-cover" /><div className="min-w-0"><p className="truncate text-xs font-semibold text-[#14162A]">{sceneName}</p><p className="mt-1 text-[11px] text-[#777B91]">{scene ? `${scene.actionCount} ${scene.actionCount === 1 ? 'action' : 'actions'}` : schedule ? `${schedule.sceneActionCount} ${schedule.sceneActionCount === 1 ? 'action' : 'actions'}` : 'Scene details unavailable'}</p></div></div>{(scene?.id ?? schedule?.sceneId) ? <a href={`/scenes/${scene?.id ?? schedule?.sceneId}`} className="mt-3 inline-flex w-full items-center justify-center rounded-xl border border-[#DEDDF5] px-3 py-2 text-[11px] font-semibold text-[#514AE2] hover:bg-[#F7F6FF]">View scene</a> : null}</OwnerCard>;
}

function sceneImage(scene: { id: string; name: string; iconKey?: string | null }): string {
  const key = `${scene.iconKey ?? ''} ${scene.name}`.toLowerCase();
  if (key.includes('movie')) return '/images/scene-movie.png';
  if (key.includes('night') || key.includes('sleep')) return '/images/scene-bedroom.png';
  if (key.includes('morning') || key.includes('welcome')) return '/images/scene-living.png';
  if (key.includes('relax')) return '/images/scene-relax.png';
  if (key.includes('away')) return '/images/villa-marrakech.png';
  if (key.includes('off')) return '/images/scene-neutral.png';
  return '/images/scene-living.png';
}
