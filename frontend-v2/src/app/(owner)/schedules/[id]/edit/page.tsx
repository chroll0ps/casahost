'use client';

import Link from 'next/link';
import { Archive, ArrowRight, CheckCircle2, RefreshCw, Save } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError } from '@/lib/api/client';
import { OwnerCard, OwnerState } from '@/components/owner/OwnerUI';
import { ScheduleArchiveDialog } from '@/components/schedules/ScheduleArchiveDialog';
import { ScheduleForm, ScheduleFormState } from '@/components/schedules/ScheduleForm';
import { ScheduleScenePreview, ScheduleSummary } from '@/components/schedules/ScheduleSummary';
import { ScheduleHero, ScheduleHeader } from '@/components/schedules/SchedulePagePrimitives';
import { ScheduleRunHistoryTable } from '@/components/schedules/ScheduleRunHistoryTable';
import { ScheduleToggle } from '@/components/schedules/ScheduleToggle';
import { useArchiveSchedule, useSchedule, useUpdateSchedule } from '@/hooks/useSchedules';
import { useScheduleRunHistory } from '@/hooks/useScheduleRuns';
import { useOwnerProperty } from '@/hooks/useOwnerProperty';
import { useAuthStore } from '@/lib/stores/useAuthStore';
import { Schedule, UpdateScheduleRequest } from '@/types/schedule';
import { notifyOwner } from '@/components/owner/OwnerNotifications';

function canManage(role?: string): boolean {
  return role !== 'authorized_member' && role !== 'guest';
}

export default function EditSchedulePage() {
  const { id } = useParams<{ id: string }>();
  const scheduleId = String(id ?? '');
  const router = useRouter();
  const role = useAuthStore((state) => state.user?.role);
  const { houses, isLoading: propertiesLoading } = useOwnerProperty();
  const scheduleQuery = useSchedule(scheduleId);
  const schedule = scheduleQuery.data;
  const runsQuery = useScheduleRunHistory({ scheduleId, page: 0, limit: 1 });
  const updateMutation = useUpdateSchedule(scheduleId);
  const archiveMutation = useArchiveSchedule();
  const [formState, setFormState] = useState<ScheduleFormState>();
  const [archiveOpen, setArchiveOpen] = useState(false);

  if (scheduleQuery.isLoading) return <OwnerState type="loading" title="Loading schedule" message="Bringing the latest version into the editor." />;
  if (scheduleQuery.error || !schedule) return <OwnerState type="error" title="Schedule unavailable" message="We couldn’t find this schedule just now. Please try again." onRetry={() => scheduleQuery.refetch()} />;
  if (propertiesLoading) return <OwnerState type="loading" title="Preparing the editor" message="Finding the properties available to your account." />;
  if (!canManage(role)) return <OwnerState type="error" title="Schedule management unavailable" message="Your account can view schedules but cannot change them." onRetry={() => router.push(`/schedules/${schedule.id}`)} />;

  const conflict = updateMutation.error instanceof ApiError && updateMutation.error.status === 409;
  const reloadLatest = () => {
    updateMutation.reset();
    void scheduleQuery.refetch();
  };
  const archive = () => archiveMutation.mutate(schedule.id, { onSuccess: () => router.push('/schedules') });

  return <div className="space-y-5 pb-10">
    <ScheduleHeader backHref={`/schedules/${schedule.id}`} title="Edit Schedule" description="Refine the timing, recurrence, and behavior of this saved routine." />

    <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_240px] lg:grid-cols-[minmax(0,1fr)_280px] xl:grid-cols-[minmax(0,1fr)_310px]">
      <div className="min-w-0 space-y-5">
        <ScheduleHero schedule={schedule} />
        <OwnerCard className="p-5 sm:p-6">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#14162A]">Schedule details</h2>
              <p className="mt-1 text-xs text-[#777B91]">Changes are checked against version {schedule.version} before they are saved.</p>
            </div>
            <span className="rounded-full bg-[#F0EFFF] px-2.5 py-1 text-[10px] font-semibold text-[#514AE2]">Version {schedule.version}</span>
          </div>
          {conflict ? <div role="alert" className="mb-5 flex flex-col gap-3 rounded-2xl border border-[#F1D2B3] bg-[#FFF9F1] p-4 sm:flex-row sm:items-center sm:justify-between"><div className="flex items-start gap-2.5 text-xs leading-5 text-[#875F31]"><RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-[#B16A00]" /><span>This schedule was changed elsewhere. Reload the latest version before saving.</span></div><button type="button" onClick={reloadLatest} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E5D1B5] bg-white px-3 py-2 text-[11px] font-semibold text-[#875F31] hover:bg-[#FFFDF8]"><RefreshCw className="h-3.5 w-3.5" />Reload latest</button></div> : null}
          <ScheduleForm key={`${schedule.id}-${schedule.version}`} mode="edit" houses={houses} initialSchedule={schedule} formId="edit-schedule-form" isSubmitting={updateMutation.isPending} onStateChange={setFormState} onSubmit={(request) => updateMutation.mutate(request as UpdateScheduleRequest, { onSuccess: (updated) => { notifyOwner({ tone: 'success', title: 'Schedule updated', message: 'Your schedule changes were saved.' }); router.push(`/schedules/${updated.id}`); } })} />
          <div className="mt-5 border-t border-[#ECECF3] pt-4 text-[11px] text-[#85899B]">Save changes to apply them to future runs. The linked scene and its actions are not modified here.</div>
        </OwnerCard>
        {runsQuery.isLoading ? <OwnerCard className="h-36 animate-pulse bg-[#EDEDF6] p-0" /> : runsQuery.error ? <OwnerCard className="p-5 text-xs text-[#777B91]">Latest execution details are unavailable right now.</OwnerCard> : <ScheduleRunHistoryTable runs={runsQuery.data?.content ?? []} title="Latest recorded run" compact />}
      </div>

      <aside id="edit-schedule-context" className="space-y-4 lg:sticky lg:top-5" aria-label="Edit schedule context">
        <EditActionRail schedule={schedule} formId="edit-schedule-form" isSaving={updateMutation.isPending} onArchive={() => setArchiveOpen(true)} />
        <ScheduleSummary state={formState} houses={houses} initialSchedule={schedule} title="Schedule summary" />
        <ScheduleScenePreview schedule={schedule} />
        <OwnerCard className="p-5"><h2 className="text-sm font-semibold text-[#14162A]">What changes next</h2><p className="mt-3 text-xs leading-5 text-[#777B91]">Review the form values before saving. Version {schedule.version} is the latest version currently loaded.</p><div className="mt-4 rounded-2xl bg-[#F8F8FD] p-3 text-[11px] text-[#697087]"><CheckCircle2 className="mr-1.5 inline h-3.5 w-3.5 text-[#20B15A]" />Future runs use the saved timezone and recurrence.</div></OwnerCard>
      </aside>
    </div>

    <ScheduleArchiveDialog scheduleName={schedule.name} open={archiveOpen} isPending={archiveMutation.isPending} errorMessage={archiveMutation.error?.message} onClose={() => setArchiveOpen(false)} onConfirm={archive} />
  </div>;
}

function EditActionRail({ schedule, formId, isSaving, onArchive }: { schedule: Schedule; formId: string; isSaving: boolean; onArchive: () => void }) {
  return <section className="rounded-[20px] border border-[#E8E9F1] bg-white p-4 shadow-[0_8px_30px_rgba(54,56,104,0.035)]"><div className="flex flex-col gap-2"><button form={formId} type="submit" disabled={isSaving} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#5B54E8] px-4 py-2.5 text-xs font-semibold text-white shadow-[0_8px_18px_rgba(91,84,232,0.18)] hover:bg-[#4F48D5] disabled:cursor-not-allowed disabled:opacity-50"><Save className="h-3.5 w-3.5" />{isSaving ? 'Saving…' : 'Save changes'}</button><div className="flex items-center justify-between rounded-xl border border-[#E5E6EF] bg-[#FCFCFE] px-3 py-2"><span className="text-xs font-semibold text-[#41465C]">{schedule.enabled ? 'Pause schedule' : 'Resume schedule'}</span><ScheduleToggle schedule={schedule} compact /></div><button type="button" onClick={onArchive} className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#F0D1D1] bg-[#FFFDFD] px-4 py-2.5 text-xs font-semibold text-[#C94343] hover:bg-[#FFF5F5]"><Archive className="h-3.5 w-3.5" />Archive schedule</button></div><p className="mt-3 text-[10px] leading-4 text-[#85899B]">Changes apply to future runs after a successful save.</p></section>;
}
