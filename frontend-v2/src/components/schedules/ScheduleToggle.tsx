'use client';

import Link from 'next/link';
import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { ApiError } from '@/lib/api/client';
import { useUpdateSchedule } from '@/hooks/useSchedules';
import { scheduleKeys } from '@/lib/realtime/realtime-cache-updaters';
import { useQueryClient } from '@tanstack/react-query';
import { Switch } from '@/components/ui/Switch';
import { notifyOwner } from '@/components/owner/OwnerNotifications';
import { Schedule } from '@/types/schedule';
import { scheduleNeedsFutureTimeBeforeEnable, schedulePastTimeMessage, scheduleToRequest } from './scheduleUtils';

export function ScheduleToggle({ schedule, compact = false }: { schedule: Schedule; compact?: boolean }) {
  const queryClient = useQueryClient();
  const mutation = useUpdateSchedule(schedule.id);
  const [localError, setLocalError] = useState<string | null>(null);
  const conflict = mutation.error instanceof ApiError && mutation.error.status === 409;
  const requiresNewTime = scheduleNeedsFutureTimeBeforeEnable(schedule);
  const pastTimeResponse = mutation.error instanceof ApiError && apiErrorCode(mutation.error) === 'SCHEDULE_ONCE_IN_PAST';

  const update = (enabled: boolean) => {
    if (enabled && requiresNewTime) {
      setLocalError(schedulePastTimeMessage);
      notifyOwner({ tone: 'warning', title: 'Schedule time has passed', message: 'Edit the schedule time before enabling it.' });
      return;
    }
    setLocalError(null);
    mutation.mutate(scheduleToRequest(schedule, enabled), {
      onSuccess: (updatedSchedule) => {
        setLocalError(null);
        notifyOwner({
          tone: 'success',
          title: updatedSchedule.enabled ? 'Schedule enabled' : 'Schedule paused',
          message: updatedSchedule.enabled ? 'Your schedule is ready for its next occurrence.' : 'Future occurrences are paused until you enable it again.',
        });
      },
      onError: (error) => {
        if (error instanceof ApiError && apiErrorCode(error) === 'SCHEDULE_ONCE_IN_PAST') {
          setLocalError(schedulePastTimeMessage);
        }
      },
    });
  };

  const reload = () => {
    mutation.reset();
    void queryClient.refetchQueries({ queryKey: scheduleKeys.all });
  };

  return <div className="min-w-0">
    <div className="flex items-center gap-2">
      <Switch checked={schedule.enabled} onCheckedChange={update} disabled={mutation.isPending || requiresNewTime} aria-describedby={requiresNewTime || localError || pastTimeResponse ? `schedule-time-help-${schedule.id}` : undefined} aria-label={`${schedule.enabled ? 'Pause' : 'Enable'} ${schedule.name}`} className="data-[state=checked]:bg-[#5B54E8]" />
      {!compact ? <span className="text-[11px] font-medium text-[#777B91]">{mutation.isPending ? 'Saving…' : schedule.enabled ? 'Enabled' : 'Paused'}</span> : null}
    </div>
    {conflict ? <div role="alert" className="mt-2 max-w-[260px] rounded-xl border border-[#F1D2B3] bg-[#FFF9F1] p-2.5 text-[10px] leading-4 text-[#875F31]">
      <p>This schedule was changed elsewhere. Reload the latest version before saving.</p>
      <button type="button" onClick={reload} className="mt-1.5 inline-flex items-center gap-1 font-semibold text-[#514AE2] hover:underline"><RotateCcw className="h-3 w-3" />Reload latest</button>
    </div> : null}
    {requiresNewTime || localError || pastTimeResponse ? <p id={`schedule-time-help-${schedule.id}`} role="alert" className="mt-2 max-w-[260px] text-[10px] leading-4 text-[#875F31]">{schedulePastTimeMessage} <Link href={`/schedules/${schedule.id}/edit`} className="font-semibold text-[#514AE2] hover:underline">Edit schedule</Link></p> : null}
  </div>;
}

function apiErrorCode(error: ApiError): string | undefined {
  if (!error.details || typeof error.details !== 'object' || !('code' in error.details)) return undefined;
  const code = (error.details as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}
