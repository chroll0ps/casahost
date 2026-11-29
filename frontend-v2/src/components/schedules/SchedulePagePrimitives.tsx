'use client';

import Link from 'next/link';
import { ArrowLeft, CalendarClock, CheckCircle2, Clock3, Sparkles } from 'lucide-react';
import { OwnerCard, OwnerState, PropertyImage } from '@/components/owner/OwnerUI';
import { Schedule } from '@/types/schedule';
import { scenePresentationImage } from '@/components/scenes/scenePresentation';
import { formatDateTime, formatTime, recurrenceLabel } from './scheduleUtils';
import { ScheduleStatusBadge } from './ScheduleStatusBadge';

export function ScheduleHeader({
  eyebrow,
  title,
  description,
  action,
  backHref,
  backLabel = 'Back to schedules',
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
  backHref?: string;
  backLabel?: string;
}) {
  return <div className="flex flex-wrap items-end justify-between gap-4">
    <div>
      {backHref ? <Link href={backHref} className="mb-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#514AE2] hover:underline"><ArrowLeft className="h-3.5 w-3.5" />{backLabel}</Link> : null}
      {eyebrow ? <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#817AFF]">{eyebrow}</p> : null}
      <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.045em] text-[#14162A]">{title}</h1>
      {description ? <p className="mt-1 max-w-2xl text-sm leading-6 text-[#777B91]">{description}</p> : null}
    </div>
    {action ? <div className="flex items-center gap-2">{action}</div> : null}
  </div>;
}

export function ScheduleHero({ schedule, create = false }: { schedule?: Schedule; create?: boolean }) {
  const image = schedule ? scenePresentationImage({ id: schedule.sceneId, name: schedule.sceneName || schedule.name, iconKey: schedule.sceneIconKey ?? schedule.iconKey }) : '/images/scene-living.png';
  return <section className="relative min-h-[190px] overflow-hidden rounded-[24px] border border-[#E7E8F1] bg-[#24204F] shadow-[0_12px_36px_rgba(54,56,104,0.06)] sm:min-h-[220px]">
    <PropertyImage src={image} alt="" className="absolute inset-0 h-full w-full object-cover opacity-80" />
    <div className="absolute inset-0 bg-gradient-to-r from-[#201B55] via-[#2D276E]/78 to-transparent" />
    <div className="relative flex min-h-[190px] max-w-xl flex-col justify-center p-6 text-white sm:min-h-[220px] sm:p-8">
      <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-white/65">{create ? 'Smart home scheduling' : schedule?.enabled ? 'Ready for your home' : 'Currently paused'}</p>
      <h2 className="mt-2 text-2xl font-semibold tracking-[-0.04em] sm:text-3xl">{create ? 'Make every moment effortlessly perfect.' : schedule?.name ?? 'Your schedule'}</h2>
      <p className="mt-3 max-w-md text-sm leading-6 text-white/75">{create ? 'Set the rhythm of your home with a saved scene, a local time, and a routine that feels natural.' : schedule?.description || 'A considered rhythm for the moments you enjoy most.'}</p>
      {schedule ? <div className="mt-5 flex flex-wrap items-center gap-2"><ScheduleStatusBadge enabled={schedule.enabled} /><span className="rounded-full bg-white/12 px-3 py-1.5 text-[11px] font-medium text-white/85">{formatTime(schedule.localTime)} · {recurrenceLabel(schedule.recurrenceType, schedule.daysOfWeek)}</span></div> : null}
    </div>
  </section>;
}

export function ScheduleMetadata({ schedule }: { schedule: Schedule }) {
  const items = [
    ['Linked scene', schedule.sceneName || 'Unavailable'],
    ['Property', schedule.propertyName || schedule.propertyId || 'Unavailable'],
    ['Recurrence', recurrenceLabel(schedule.recurrenceType, schedule.daysOfWeek)],
    ['Next run', schedule.enabled && schedule.nextRunAt ? formatDateTime(schedule.nextRunAt) : schedule.enabled ? 'No future run' : 'Paused'],
    ['Timezone', schedule.timezone],
    ['Version', String(schedule.version)],
  ];
  return <div className="grid gap-px overflow-hidden rounded-[20px] border border-[#E7E8F1] bg-[#E7E8F1] sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">{items.map(([label, value]) => <div key={label} className="bg-white px-4 py-4"><p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#85899B]">{label}</p><p className="mt-1 truncate text-xs font-semibold text-[#41465C]" title={value}>{value}</p></div>)}</div>;
}

export function ScheduleLoadingState({ title = 'Loading schedules' }: { title?: string }) {
  return <div className="space-y-5" aria-busy="true"><div className="h-10 w-2/3 animate-pulse rounded-xl bg-[#EDEDF6]" /><div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]"><div className="space-y-4"><div className="h-48 animate-pulse rounded-[24px] bg-[#EDEDF6]" /><div className="grid gap-3 md:grid-cols-2"><div className="h-64 animate-pulse rounded-[20px] bg-[#EDEDF6]" /><div className="h-64 animate-pulse rounded-[20px] bg-[#EDEDF6]" /></div></div><div className="h-64 animate-pulse rounded-[20px] bg-[#EDEDF6]" /></div><p className="sr-only">{title}</p></div>;
}

export function ScheduleEmpty({ title, message, action }: { title: string; message: string; action?: React.ReactNode }) {
  return <OwnerCard className="p-10 text-center"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F0EFFF] text-[#5B54E8]"><CalendarClock className="h-6 w-6" /></div><h2 className="mt-4 text-base font-semibold text-[#14162A]">{title}</h2><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#777B91]">{message}</p>{action ? <div className="mt-5 flex justify-center">{action}</div> : null}</OwnerCard>;
}

export function ScheduleMetric({ label, value, icon: Icon, tone = 'indigo' }: { label: string; value: React.ReactNode; icon: React.ComponentType<{ className?: string }>; tone?: 'indigo' | 'green' | 'orange' }) {
  const classes = tone === 'green' ? 'bg-[#EAF9F1] text-[#20B15A]' : tone === 'orange' ? 'bg-[#FFF4E9] text-[#D97706]' : 'bg-[#F0EFFF] text-[#5B54E8]';
  return <div className="flex items-center gap-3"><span className={`flex h-10 w-10 items-center justify-center rounded-2xl ${classes}`}><Icon className="h-5 w-5" /></span><div><p className="text-xs text-[#777B91]">{label}</p><p className="mt-0.5 text-xl font-semibold tracking-tight text-[#14162A]">{value}</p></div></div>;
}

export function FriendlyScheduleTip({ children }: { children: React.ReactNode }) {
  return <div className="flex items-start gap-2 rounded-2xl bg-[#F8F8FD] p-3 text-[11px] leading-5 text-[#697087]"><Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8B86EF]" />{children}</div>;
}

export function ScheduleRunSummary({ schedule }: { schedule: Schedule }) {
  return <OwnerCard className="p-5"><div className="flex items-center justify-between gap-3"><div><h2 className="text-sm font-semibold text-[#14162A]">Next scheduled</h2><p className="mt-1 text-[11px] text-[#85899B]">The next time your home will follow this routine.</p></div><Clock3 className="h-4 w-4 text-[#8B86EF]" /></div>{schedule.enabled && schedule.nextRunAt ? <div className="mt-5 rounded-2xl bg-[#F8F8FD] p-4"><div className="flex items-center gap-2 text-xs font-semibold text-[#514AE2]"><CheckCircle2 className="h-4 w-4" />{formatDateTime(schedule.nextRunAt)}</div><p className="mt-2 text-[11px] text-[#777B91]">{formatTime(schedule.localTime)} · {schedule.timezone}</p></div> : <div className="mt-5 rounded-2xl bg-[#F8F8FD] p-4 text-xs text-[#85899B]">{schedule.enabled ? 'No future run scheduled.' : 'This schedule is paused.'}</div>}</OwnerCard>;
}
