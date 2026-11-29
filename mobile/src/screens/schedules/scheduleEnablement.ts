import {
  ScheduleSummaryDto,
} from '../../types/schedule';

export const schedulePastTimeMessage =
  'This schedule has already passed. Edit its time before enabling it.';

export type ScheduleToggleFeedback = {
  type: 'success' | 'error' | 'info';
  title: string;
  subtitle: string;
};

/**
 * Returns true when the summary already proves that a paused schedule has no
 * remaining occurrence. This only guards the mobile control; the server
 * remains authoritative for every update.
 */
export function scheduleNeedsFutureTimeBeforeEnable(
  schedule: ScheduleSummaryDto,
  now = new Date()
): boolean {
  if (schedule.enabled) return false;

  if (schedule.recurrenceType === 'ONCE') {
    if (schedule.nextRunAt) {
      const nextRun = Date.parse(schedule.nextRunAt);
      return Number.isFinite(nextRun) && nextRun <= now.getTime();
    }
    return isOneTimePast(schedule, now);
  }

  if (!schedule.endDate) return false;
  return !hasFutureRecurringOccurrence(schedule, now);
}

export function scheduleErrorCode(error: unknown): string | undefined {
  const candidate = error as {
    code?: unknown;
    details?: { code?: unknown };
    response?: { data?: { code?: unknown; errorCode?: unknown } };
  };
  const values = [
    candidate?.details?.code,
    candidate?.response?.data?.code,
    candidate?.response?.data?.errorCode,
    candidate?.code,
  ];
  return values.find((value): value is string => typeof value === 'string');
}

export function getScheduleToggleErrorFeedback(error: unknown): ScheduleToggleFeedback {
  const candidate = error as { statusCode?: number };
  const code = scheduleErrorCode(error);

  if (code === 'SCHEDULE_ONCE_IN_PAST') {
    return {
      type: 'info',
      title: 'Choose a future time',
      subtitle: schedulePastTimeMessage,
    };
  }
  if (code === 'SCHEDULE_VERSION_CONFLICT' || candidate?.statusCode === 409) {
    return {
      type: 'info',
      title: 'Schedule updated elsewhere',
      subtitle: 'Review the latest schedule before making another change.',
    };
  }
  if (candidate?.statusCode === 401) {
    return {
      type: 'error',
      title: 'Please sign in again',
      subtitle: 'Your session needs to be refreshed before changing this schedule.',
    };
  }
  if (candidate?.statusCode === 403) {
    return {
      type: 'error',
      title: 'Schedule not changed',
      subtitle: 'You do not have permission to change this schedule.',
    };
  }
  if (candidate?.statusCode === 404) {
    return {
      type: 'error',
      title: 'Schedule unavailable',
      subtitle: 'This schedule is no longer available here.',
    };
  }
  if (error instanceof Error && error.message.toLowerCase().includes('offline')) {
    return {
      type: 'error',
      title: 'You’re offline',
      subtitle: 'Reconnect before changing this schedule.',
    };
  }
  return {
    type: 'error',
    title: 'Couldn’t change schedule',
    subtitle: 'Please try again.',
  };
}

function isOneTimePast(schedule: ScheduleSummaryDto, now: Date): boolean {
  const localDate = dateInTimezone(now, schedule.timezone);
  if (schedule.startDate < localDate) return true;
  if (schedule.startDate > localDate) return false;
  return !isLocalTimeFuture(schedule.localTime, now, schedule.timezone);
}

function hasFutureRecurringOccurrence(
  schedule: ScheduleSummaryDto,
  now: Date
): boolean {
  const today = dateInTimezone(now, schedule.timezone);
  const firstDate = schedule.startDate > today ? schedule.startDate : today;
  const endDate = schedule.endDate;
  if (!endDate || firstDate > endDate) return false;

  // All supported weekly patterns repeat within seven calendar days. A
  // bounded look-ahead avoids reimplementing the backend recurrence engine.
  for (let offset = 0; offset < 7; offset += 1) {
    const candidate = addCalendarDays(firstDate, offset);
    if (candidate > endDate) break;
    if (!matchesRecurrence(schedule, candidate)) continue;
    if (candidate > today) return true;
    if (candidate === today && isLocalTimeFuture(schedule.localTime, now, schedule.timezone)) {
      return true;
    }
  }
  return false;
}

function matchesRecurrence(schedule: ScheduleSummaryDto, date: string): boolean {
  const day = dayName(date);
  if (schedule.recurrenceType === 'DAILY') return true;
  if (schedule.recurrenceType === 'WEEKDAYS') return day !== 'SATURDAY' && day !== 'SUNDAY';
  if (schedule.recurrenceType === 'WEEKENDS') return day === 'SATURDAY' || day === 'SUNDAY';
  return (schedule.daysOfWeek ?? []).includes(day as NonNullable<ScheduleSummaryDto['daysOfWeek']>[number]);
}

function isLocalTimeFuture(localTime: string, now: Date, timezone: string): boolean {
  const [hours, minutes] = localTime.split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return false;
  const current = localTimeParts(now, timezone);
  return hours * 60 + minutes > current.hours * 60 + current.minutes;
}

function dateInTimezone(now: Date, timezone: string): string {
  const parts = zonedParts(now, timezone, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function localTimeParts(now: Date, timezone: string): { hours: number; minutes: number } {
  const parts = zonedParts(now, timezone, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return { hours: Number(parts.hour), minutes: Number(parts.minute) };
}

function zonedParts(
  now: Date,
  timezone: string,
  options: Intl.DateTimeFormatOptions
): Record<string, string> {
  const format = (timeZone: string) =>
    Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', { timeZone, ...options })
        .formatToParts(now)
        .filter((part) => part.type !== 'literal')
        .map((part) => [part.type, part.value])
    );
  try {
    return format(timezone);
  } catch {
    return format('UTC');
  }
}

function dayName(value: string): string {
  const date = new Date(`${value}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return '';
  return ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'][date.getUTCDay()];
}

function addCalendarDays(value: string, days: number): string {
  const date = new Date(`${value}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
