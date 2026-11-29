import { CreateScheduleRequest, Schedule, ScheduleRecurrenceType, ScheduleRun, ScheduleRunStatus, UpdateScheduleRequest } from '@/types/schedule';

export const scheduleDays: Array<{ value: string; label: string; short: string }> = [
  { value: 'MONDAY', label: 'Monday', short: 'Mon' },
  { value: 'TUESDAY', label: 'Tuesday', short: 'Tue' },
  { value: 'WEDNESDAY', label: 'Wednesday', short: 'Wed' },
  { value: 'THURSDAY', label: 'Thursday', short: 'Thu' },
  { value: 'FRIDAY', label: 'Friday', short: 'Fri' },
  { value: 'SATURDAY', label: 'Saturday', short: 'Sat' },
  { value: 'SUNDAY', label: 'Sunday', short: 'Sun' },
];

export const recurrenceOptions: Array<{ value: ScheduleRecurrenceType; label: string; helper: string }> = [
  { value: 'ONCE', label: 'Once', helper: 'Run one time' },
  { value: 'DAILY', label: 'Every day', helper: 'Run each day' },
  { value: 'WEEKDAYS', label: 'Weekdays', helper: 'Monday to Friday' },
  { value: 'WEEKENDS', label: 'Weekends', helper: 'Saturday and Sunday' },
  { value: 'CUSTOM_DAYS', label: 'Custom days', helper: 'Choose specific days' },
];

export function normalizeScheduleTime(value?: string | null): string {
  if (!value) return '';
  return value.length >= 5 ? value.slice(0, 5) : value;
}

export function recurrenceLabel(type?: ScheduleRecurrenceType, days: string[] = []): string {
  if (!type) return 'Not selected';
  if (type === 'ONCE') return 'Once';
  if (type === 'DAILY') return 'Every day';
  if (type === 'WEEKDAYS') return 'Weekdays';
  if (type === 'WEEKENDS') return 'Weekends';
  const selected = scheduleDays.filter((day) => days.includes(day.value)).map((day) => day.short);
  return selected.length ? selected.join(', ') : 'Custom days';
}

export function scheduleToRequest(schedule: Schedule, enabled = schedule.enabled): UpdateScheduleRequest {
  return {
    propertyId: Number(schedule.propertyId),
    sceneId: Number(schedule.sceneId),
    name: schedule.name,
    ...(schedule.description ? { description: schedule.description } : {}),
    ...(schedule.iconKey ? { iconKey: schedule.iconKey } : {}),
    enabled,
    timezone: schedule.timezone,
    recurrenceType: schedule.recurrenceType,
    localTime: normalizeScheduleTime(schedule.localTime),
    startDate: schedule.startDate,
    ...(schedule.endDate ? { endDate: schedule.endDate } : {}),
    daysOfWeek: schedule.recurrenceType === 'CUSTOM_DAYS' ? schedule.daysOfWeek : [],
    version: schedule.version,
  };
}

export const schedulePastTimeMessage = 'This schedule has already passed. Edit its time before enabling it.';

/**
 * Returns true only when the schedule data makes it safe to know that there
 * is no future occurrence to resume. The server remains the authority for
 * every recurrence edge case that cannot be determined from the schedule
 * summary alone.
 */
export function scheduleNeedsFutureTimeBeforeEnable(schedule: Schedule, now = new Date()): boolean {
  if (schedule.enabled) return false;

  if (schedule.recurrenceType === 'ONCE') {
    if (schedule.nextRunAt) {
      const nextRun = Date.parse(schedule.nextRunAt);
      return Number.isFinite(nextRun) && nextRun <= now.getTime();
    }
    return isLocalScheduleTimePast(schedule, now);
  }

  if (!schedule.endDate) return false;
  return !hasFutureRecurringOccurrence(schedule, now);
}

/**
 * A paused recurring schedule can be resumed only when the current schedule
 * window still contains an occurrence.  This is a client-side safety hint;
 * the schedule service remains the authority for the final update.
 */
function hasFutureRecurringOccurrence(schedule: Schedule, now: Date): boolean {
  const today = dateInScheduleTimezone(now, schedule.timezone);
  const firstDate = schedule.startDate > today ? schedule.startDate : today;
  if (firstDate > schedule.endDate!) return false;

  // Every supported recurring pattern repeats within seven calendar days.
  // Looking ahead one week is enough to identify whether a bounded window has
  // another matching day without duplicating the backend's recurrence engine.
  for (let offset = 0; offset < 7; offset += 1) {
    const candidate = addCalendarDays(firstDate, offset);
    if (candidate > schedule.endDate!) break;
    if (!recurrenceMatchesDate(schedule, candidate)) continue;
    if (candidate > today) return true;
    if (candidate === today && isLocalTimeFuture(schedule, now)) return true;
  }
  return false;
}

function recurrenceMatchesDate(schedule: Schedule, date: string): boolean {
  const day = dayNameForDate(date);
  if (schedule.recurrenceType === 'DAILY') return true;
  if (schedule.recurrenceType === 'WEEKDAYS') return day !== 'SATURDAY' && day !== 'SUNDAY';
  if (schedule.recurrenceType === 'WEEKENDS') return day === 'SATURDAY' || day === 'SUNDAY';
  return schedule.daysOfWeek.includes(day);
}

function dayNameForDate(value: string): string {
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

function isLocalScheduleTimePast(schedule: Schedule, now: Date): boolean {
  const localDate = dateInScheduleTimezone(now, schedule.timezone);
  if (schedule.startDate < localDate) return true;
  if (schedule.startDate > localDate) return false;

  return !isLocalTimeFuture(schedule, now);
}

function isLocalTimeFuture(schedule: Schedule, now: Date): boolean {
  const [hours, minutes] = normalizeScheduleTime(schedule.localTime).split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return false;
  const parts = timeInScheduleTimezone(now, schedule.timezone);
  return hours * 60 + minutes > parts.hours * 60 + parts.minutes;
}

function dateInScheduleTimezone(now: Date, timezone: string): string {
  const parts = zonedParts(now, timezone, { year: 'numeric', month: '2-digit', day: '2-digit' });
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function timeInScheduleTimezone(now: Date, timezone: string): { hours: number; minutes: number } {
  const parts = zonedParts(now, timezone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return { hours: Number(parts.hour), minutes: Number(parts.minute) };
}

function zonedParts(now: Date, timezone: string, options: Intl.DateTimeFormatOptions): Record<string, string> {
  try {
    return Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: timezone, ...options })
      .formatToParts(now)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value]));
  } catch {
    return Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', ...options })
      .formatToParts(now)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value]));
  }
}

export function formatDateTime(value?: string | null, fallback = 'Unavailable'): string {
  if (!value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function formatDateOnly(value?: string | null, fallback = 'Not set'): string {
  if (!value) return fallback;
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return fallback;
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
}

export function formatTime(value?: string | null, fallback = 'Not set'): string {
  const normalized = normalizeScheduleTime(value);
  if (!normalized) return fallback;
  const [hours, minutes] = normalized.split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return fallback;
  const date = new Date(2000, 0, 1, hours, minutes);
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
}

export function formatRunStatus(status: ScheduleRunStatus): string {
  const labels: Record<ScheduleRunStatus, string> = {
    PENDING: 'Pending',
    CLAIMED: 'Claimed',
    TRIGGERED: 'Triggered',
    SUCCESS: 'Success',
    FAILED: 'Failed',
    SKIPPED: 'Skipped',
  };
  return labels[status];
}

export function runStatusTone(status: ScheduleRunStatus): string {
  if (status === 'SUCCESS') return 'bg-[#EAF9F1] text-[#168E4D]';
  if (status === 'FAILED') return 'bg-[#FFF0F0] text-[#C83D3D]';
  if (status === 'SKIPPED') return 'bg-[#F1F1F6] text-[#6C7084]';
  if (status === 'TRIGGERED') return 'bg-[#EEEFFF] text-[#514AE2]';
  return 'bg-[#FFF7E9] text-[#B16A00]';
}

export function runStatusDotTone(status: ScheduleRunStatus): string {
  if (status === 'SUCCESS') return 'bg-[#20B15A]';
  if (status === 'FAILED') return 'bg-[#EF4444]';
  if (status === 'SKIPPED') return 'bg-[#9296A7]';
  if (status === 'TRIGGERED') return 'bg-[#5B54E8]';
  return 'bg-[#F59E0B]';
}

export function runOccurredAt(run: ScheduleRun): string | null {
  return run.completedAt ?? run.startedAt ?? run.claimedAt ?? run.createdAt ?? null;
}

export function createSchedulePayload(values: {
  propertyId: string;
  sceneId: string;
  name: string;
  description?: string;
  iconKey?: string;
  enabled: boolean;
  timezone: string;
  recurrenceType: ScheduleRecurrenceType;
  localTime: string;
  startDate: string;
  endDate?: string;
  daysOfWeek: string[];
}): CreateScheduleRequest {
  const payload: CreateScheduleRequest = {
    propertyId: Number(values.propertyId),
    sceneId: Number(values.sceneId),
    name: values.name.trim(),
    enabled: values.enabled,
    timezone: values.timezone.trim(),
    recurrenceType: values.recurrenceType,
    localTime: values.localTime,
    startDate: values.startDate,
    daysOfWeek: values.recurrenceType === 'CUSTOM_DAYS' ? values.daysOfWeek : [],
  };
  if (values.description?.trim()) payload.description = values.description.trim();
  if (values.iconKey?.trim()) payload.iconKey = values.iconKey.trim();
  if (values.endDate) payload.endDate = values.endDate;
  return payload;
}
