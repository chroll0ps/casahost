'use client';

import Link from 'next/link';
import { Archive, ArrowRight, Edit3, ExternalLink, RefreshCw } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError } from '@/lib/api/client';
import { OwnerCard, OwnerState } from '@/components/owner/OwnerUI';
import { ScheduleArchiveDialog } from '@/components/schedules/ScheduleArchiveDialog';
import { ScheduleRunHistoryTable } from '@/components/schedules/ScheduleRunHistoryTable';
import { ScheduleScenePreview } from '@/components/schedules/ScheduleSummary';
import { ScheduleHeader, ScheduleHero, ScheduleMetadata, ScheduleRunSummary } from '@/components/schedules/SchedulePagePrimitives';
import { ScheduleToggle } from '@/components/schedules/ScheduleToggle';
import { formatDateOnly, formatDateTime, formatTime, recurrenceLabel } from '@/components/schedules/scheduleUtils';
import { useArchiveSchedule, useSchedule } from '@/hooks/useSchedules';
import { useAuthStore } from '@/lib/stores/useAuthStore';
import { useScheduleRunHistory } from '@/hooks/useScheduleRuns';

function canManage(role?: string): boolean { return role !== 'authorized_member' && role !== 'guest'; }

export default function ScheduleDetailPage() {
  const { id } = useParams<{ id: string }>();
  const scheduleId = String(id ?? '');
  const router = useRouter();
  const role = useAuthStore((state) => state.user?.role);
  const scheduleQuery = useSchedule(scheduleId);
  const runsQuery = useScheduleRunHistory({ scheduleId, page: 0, limit: 8 });
  const archiveMutation = useArchiveSchedule();
  const [archiveOpen, setArchiveOpen] = useState(false);
  const schedule = scheduleQuery.data;

  if (scheduleQuery.isLoading) return <div className="pt-3"><ScheduleHeader title="Schedule details" description="Bringing the latest routine into view." /><div className="mt-5"><ScheduleHero create /></div></div>;
  if (scheduleQuery.error || !schedule) return <OwnerState type="error" title="Schedule unavailable" message="We couldn’t find this schedule just now. Please try again." onRetry={() => scheduleQuery.refetch()} />;

  const manage = canManage(role);
  const archiveError = archiveMutation.error instanceof ApiError && archiveMutation.error.status === 403 ? 'Your account cannot archive this schedule.' : archiveMutation.error?.message;
  const archive = () => archiveMutation.mutate(schedule.id, { onSuccess: () => router.push('/schedules') });

  return <div className="space-y-5 pb-10">
    <ScheduleHeader backHref="/schedules" title={schedule.name} description={schedule.description || 'Review when this saved scene will be part of your home’s rhythm.'} />
    <a href="#schedule-detail-context" className="sr-only focus:not-sr-only focus:inline-flex focus:rounded-xl focus:bg-white focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-[#514AE2]">Jump to schedule context</a>
    <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_240px] lg:grid-cols-[minmax(0,1fr)_280px] xl:grid-cols-[minmax(0,1fr)_310px]">
      <div className="min-w-0 space-y-5"><ScheduleHero schedule={schedule} /><ScheduleMetadata schedule={schedule} />{runsQuery.isLoading ? <OwnerCard className="h-64 animate-pulse bg-[#EDEDF6] p-0" /> : runsQuery.error ? <OwnerCard className="p-5 text-xs text-[#B33D3D]">Recent schedule runs are unavailable right now. Try again to refresh this record.</OwnerCard> : <ScheduleRunHistoryTable runs={runsQuery.data?.content ?? []} title="Recent schedule runs" />}<OwnerCard className="p-5"><div className="flex items-center justify-between gap-3"><div><h2 className="text-sm font-semibold text-[#14162A]">Schedule details</h2><p className="mt-1 text-[11px] text-[#85899B]">The values currently stored by your home.</p></div><span className="rounded-full bg-[#F0EFFF] px-2.5 py-1 text-[10px] font-semibold text-[#514AE2]">Version {schedule.version}</span></div><dl className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3"><Info label="Start date" value={formatDateOnly(schedule.startDate)} /><Info label="End date" value={formatDateOnly(schedule.endDate, 'No end date')} /><Info label="Local time" value={`${formatTime(schedule.localTime)} · ${schedule.timezone}`} /><Info label="Recurrence" value={recurrenceLabel(schedule.recurrenceType, schedule.daysOfWeek)} /><Info label="Created" value={formatDateTime(schedule.createdAt, 'Unavailable')} /><Info label="Updated" value={formatDateTime(schedule.updatedAt, 'Unavailable')} /></dl></OwnerCard></div>
      <aside id="schedule-detail-context" className="space-y-4" aria-label="Schedule context"><OwnerCard className="p-5"><div className="flex items-center justify-between"><h2 className="text-sm font-semibold text-[#14162A]">Quick actions</h2><span className="rounded-md bg-[#F0EFFF] px-2 py-1 text-[10px] font-semibold text-[#514AE2]">{manage ? 'Manage' : 'View only'}</span></div>{manage ? <div className="mt-4 space-y-2"><div className="flex items-center justify-between rounded-xl border border-[#E5E6EF] bg-[#FCFCFE] px-3 py-2.5"><span className="text-xs font-semibold text-[#41465C]">{schedule.enabled ? 'Pause schedule' : 'Resume schedule'}</span><ScheduleToggle schedule={schedule} compact /></div><Link href={`/schedules/${schedule.id}/edit`} className="flex items-center justify-between rounded-xl border border-[#E5E6EF] px-3 py-2.5 text-xs font-semibold text-[#41465C] hover:border-[#C8C4FF]"><span className="inline-flex items-center gap-2"><Edit3 className="h-3.5 w-3.5 text-[#514AE2]" />Edit schedule</span><ArrowRight className="h-3.5 w-3.5 text-[#8B86EF]" /></Link><button type="button" onClick={() => setArchiveOpen(true)} className="flex w-full items-center justify-between rounded-xl border border-[#F0D1D1] px-3 py-2.5 text-xs font-semibold text-[#C94343] hover:bg-[#FFF5F5]"><span className="inline-flex items-center gap-2"><Archive className="h-3.5 w-3.5" />Archive schedule</span><ArrowRight className="h-3.5 w-3.5" /></button></div> : <p className="mt-4 rounded-2xl bg-[#F8F8FD] p-3 text-[11px] leading-5 text-[#777B91]">Your account can view this routine. Management actions are reserved for the primary owner.</p>}</OwnerCard><ScheduleRunSummary schedule={schedule} /><ScheduleScenePreview schedule={schedule} /><OwnerCard className="p-5"><h2 className="text-sm font-semibold text-[#14162A]">Linked scene</h2><p className="mt-3 text-xs leading-5 text-[#777B91]">This schedule opens the saved scene <span className="font-semibold text-[#41465C]">{schedule.sceneName || 'linked to your property'}</span>. The scene stays unchanged when you edit the timing.</p><Link href={`/scenes/${schedule.sceneId}`} className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#514AE2]">View scene <ExternalLink className="h-3.5 w-3.5" /></Link><p className="mt-4 flex items-start gap-2 rounded-xl bg-[#F8F8FD] p-3 text-[11px] leading-5 text-[#777B91]"><RefreshCw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8B86EF]" />Run links appear only when the backend has created a scene execution for that occurrence.</p></OwnerCard></aside>
    </div>
    <ScheduleArchiveDialog scheduleName={schedule.name} open={archiveOpen} isPending={archiveMutation.isPending} errorMessage={archiveError} onClose={() => setArchiveOpen(false)} onConfirm={archive} />
  </div>;
}

function Info({ label, value }: { label: string; value: string }) { return <div><dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#85899B]">{label}</dt><dd className="mt-1 text-xs font-medium text-[#41465C]">{value}</dd></div>; }
