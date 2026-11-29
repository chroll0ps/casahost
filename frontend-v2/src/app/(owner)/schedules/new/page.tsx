'use client';

import Link from 'next/link';
import { ArrowRight, CalendarPlus, CheckCircle2, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { OwnerCard, OwnerState, PropertyImage } from '@/components/owner/OwnerUI';
import { ScheduleForm, ScheduleFormState } from '@/components/schedules/ScheduleForm';
import { FriendlyScheduleTip, ScheduleHeader } from '@/components/schedules/SchedulePagePrimitives';
import { ScheduleScenePreview, ScheduleSummary } from '@/components/schedules/ScheduleSummary';
import { useCreateSchedule } from '@/hooks/useSchedules';
import { useOwnerProperty } from '@/hooks/useOwnerProperty';
import { useAuthStore } from '@/lib/stores/useAuthStore';
import { CreateScheduleRequest } from '@/types/schedule';

function canManage(role?: string): boolean {
  return role !== 'authorized_member' && role !== 'guest';
}

export default function NewSchedulePage() {
  const router = useRouter();
  const { houses, selectedPropertyId, isLoading: propertiesLoading } = useOwnerProperty();
  const role = useAuthStore((state) => state.user?.role);
  const mutation = useCreateSchedule();
  const [formState, setFormState] = useState<ScheduleFormState>();

  if (propertiesLoading) return <OwnerState type="loading" title="Preparing your schedule" message="Finding the properties available to your account." />;
  if (!canManage(role)) return <OwnerState type="error" title="Schedule management unavailable" message="Your account can view schedules but cannot create or change them." onRetry={() => router.push('/schedules')} />;
  if (!houses.length) return <OwnerState type="empty" title="No properties assigned" message="Connect a property before creating a schedule." onRetry={() => router.push('/schedules')} />;

  const selectedScene = formState?.values.sceneId ? formState.scenes.find((scene) => scene.id === formState.values.sceneId) : undefined;

  return <div className="space-y-5 pb-10">
    <ScheduleHeader backHref="/schedules" title="Create Smart Schedule" description="Give a saved scene a time and rhythm that feels natural." action={<Link href="/schedules" className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E6EF] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#697087] hover:border-[#C8C4FF] hover:text-[#514AE2]"><X className="h-3.5 w-3.5" />Cancel</Link>} />
    <a href="#create-schedule-context" className="sr-only focus:not-sr-only focus:inline-flex focus:rounded-xl focus:bg-white focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-[#514AE2]">Jump to schedule summary</a>

    <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_240px] lg:grid-cols-[minmax(0,1fr)_280px] xl:grid-cols-[minmax(0,1fr)_310px]">
      <div className="min-w-0 space-y-5">
        <section className="relative min-h-[190px] overflow-hidden rounded-[24px] border border-[#E7E8F1] bg-[#24204F] shadow-[0_12px_36px_rgba(54,56,104,0.06)]"><PropertyImage src="/images/scene-living.png" alt="Warm living room" className="absolute inset-0 h-full w-full object-cover opacity-80" /><div className="absolute inset-0 bg-gradient-to-r from-[#201B55] via-[#2D276E]/80 to-transparent" /><div className="relative flex min-h-[190px] max-w-xl flex-col justify-center p-7 text-white sm:p-8"><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-white/65">A calmer way to come home</p><h2 className="mt-2 text-2xl font-semibold tracking-[-0.04em]">Make every moment effortlessly perfect.</h2><p className="mt-2 max-w-md text-sm leading-6 text-white/75">Choose a real scene, set its local time, and let the home take care of the rest.</p></div></section>
        <OwnerCard className="p-5 sm:p-6"><div className="mb-5 flex items-center justify-between gap-3"><div><h2 className="text-base font-semibold text-[#14162A]">Schedule details</h2><p className="mt-1 text-xs text-[#777B91]">Choose the moment and scene your home should follow.</p></div><span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F0EFFF] text-[#5B54E8]"><CheckCircle2 className="h-4 w-4" /></span></div><ScheduleForm mode="create" houses={houses} defaultPropertyId={selectedPropertyId} formId="create-schedule-form" isSubmitting={mutation.isPending} onStateChange={setFormState} onSubmit={(request) => mutation.mutate(request as CreateScheduleRequest, { onSuccess: (schedule) => router.push(`/schedules/${schedule.id}`) })} /></OwnerCard>
      </div>

      <aside id="create-schedule-context" className="space-y-4" aria-label="Create schedule context"><ScheduleSummary state={formState} houses={houses} /><ScheduleScenePreview scene={selectedScene} /><OwnerCard className="p-5"><h2 className="text-sm font-semibold text-[#14162A]">Smart tips</h2><div className="mt-4 space-y-3"><FriendlyScheduleTip>Use the timezone shown in your home’s settings so the local time feels right wherever you are.</FriendlyScheduleTip><FriendlyScheduleTip>Pick an active scene from the selected property. The scene itself stays safely unchanged.</FriendlyScheduleTip></div></OwnerCard><OwnerCard className="p-4"><button form="create-schedule-form" type="submit" disabled={mutation.isPending} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#5B54E8] px-4 py-3 text-xs font-semibold text-white shadow-[0_8px_18px_rgba(91,84,232,0.2)] hover:bg-[#4F48D5] disabled:cursor-not-allowed disabled:opacity-50"><CalendarPlus className="h-4 w-4" />{mutation.isPending ? 'Creating…' : 'Create schedule'}</button><Link href="/schedules" className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#E5E6EF] px-4 py-2.5 text-xs font-semibold text-[#697087] hover:bg-[#FAFAFD]">Cancel <ArrowRight className="h-3.5 w-3.5" /></Link></OwnerCard></aside>
    </div>
  </div>;
}
