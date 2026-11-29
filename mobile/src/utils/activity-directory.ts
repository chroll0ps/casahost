import { ActivityFeedCategory } from '../services/activity-service';
import { OwnerActivityPageResponse, OwnerActivitySummaryResponse } from '../types/activity';
import { activityOriginLabel, activityOutcomeLabel } from './activity-presentation';

export const ACTIVITY_FILTERS: readonly { label: string; value: ActivityFeedCategory }[] = [
  { label: 'All', value: 'ALL' },
  { label: 'Devices', value: 'DEVICE' },
  { label: 'Scenes', value: 'SCENE' },
  { label: 'Automations', value: 'AUTOMATION' },
  { label: 'Schedules', value: 'SCHEDULE' },
];

export interface ActivityDaySection {
  key: string;
  title: string;
  data: OwnerActivitySummaryResponse[];
}

function validDate(value?: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function calendarKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function activityDayLabel(value?: string | null, now = new Date(), locale?: string): string {
  const date = validDate(value);
  if (!date) return 'Date unavailable';
  if (calendarKey(date) === calendarKey(now)) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (calendarKey(date) === calendarKey(yesterday)) return 'Yesterday';
  return date.toLocaleDateString(locale, {
    month: 'long', day: 'numeric',
    ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' as const } : {}),
  });
}

export function activityDirectoryTime(value?: string | null, locale?: string): string {
  return validDate(value)?.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' }) ?? 'Time unavailable';
}

export function directoryOutcomeLabel(item: OwnerActivitySummaryResponse): string {
  return item.outcome === 'RUNNING' ? 'Running' : activityOutcomeLabel(item.outcome);
}

export function directoryOriginLabel(item: OwnerActivitySummaryResponse): string {
  const origin = activityOriginLabel(item.origin);
  return item.origin === 'MANUAL' && item.actorLabel ? `${origin} · ${item.actorLabel}` : origin;
}

/** Presentation only: keep backend order and one stable identity across page boundaries. */
export function activityDaySections(
  pages: readonly OwnerActivityPageResponse[] | undefined,
  propertyId: number | null,
  now = new Date(),
  locale?: string,
): ActivityDaySection[] {
  if (!propertyId) return [];
  const seen = new Set<string>();
  const sections: ActivityDaySection[] = [];
  for (const page of pages ?? []) {
    for (const item of page.items) {
      if (!item.activityKey || seen.has(item.activityKey)) continue;
      if (item.propertyId != null && item.propertyId !== propertyId) continue;
      seen.add(item.activityKey);
      const date = validDate(item.occurredAt);
      const day = date ? calendarKey(date) : 'unknown';
      let section = sections[sections.length - 1];
      if (!section || section.key !== day) {
        section = { key: day, title: activityDayLabel(item.occurredAt, now, locale), data: [] };
        sections.push(section);
      }
      section.data.push(item);
    }
  }
  return sections;
}
