/**
 * CASAHOST Owner Mobile — M6-R2 Schedule Types & Contracts
 * 
 * Accurately models backend Java DTOs from com.casahost.backend.schedules:
 * - ScheduleRecurrenceType
 * - ScheduleDay (DayOfWeek)
 * - ScheduleRunStatus
 * - ScheduleSummaryResponse -> ScheduleSummaryDto
 * - ScheduleDetailResponse -> ScheduleDetailDto
 * - ScheduleRunResponse -> ScheduleRunDto
 * - CreateScheduleRequest
 * - UpdateScheduleRequest
 * - ScheduleChangedEvent
 * - ScheduleRunChangedEvent
 */

export type ScheduleRecurrenceType =
  | 'ONCE'
  | 'DAILY'
  | 'WEEKDAYS'
  | 'WEEKENDS'
  | 'CUSTOM_DAYS';

export type ScheduleDayOfWeek =
  | 'MONDAY'
  | 'TUESDAY'
  | 'WEDNESDAY'
  | 'THURSDAY'
  | 'FRIDAY'
  | 'SATURDAY'
  | 'SUNDAY';

export type ScheduleRunStatus =
  | 'PENDING'
  | 'CLAIMED'
  | 'TRIGGERED'
  | 'SUCCESS'
  | 'FAILED'
  | 'SKIPPED';

export interface ScheduleSummaryDto {
  id: number;
  propertyId: number;
  propertyName?: string | null;
  sceneId: number;
  sceneName?: string | null;
  sceneIconKey?: string | null;
  sceneActionCount?: number;
  name: string;
  description?: string | null;
  iconKey?: string | null;
  enabled: boolean;
  timezone: string;
  recurrenceType: ScheduleRecurrenceType;
  localTime: string;
  startDate: string;
  endDate?: string | null;
  daysOfWeek?: ScheduleDayOfWeek[];
  nextRunAt?: string | null;
  lastRunAt?: string | null;
  version: number;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface ScheduleDetailDto extends ScheduleSummaryDto {}

export interface ScheduleRunDto {
  id: number;
  scheduleId: number;
  scheduleName?: string | null;
  propertyId: number;
  propertyName?: string | null;
  plannedAt: string;
  claimedAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  status: ScheduleRunStatus;
  sceneExecutionId?: number | null;
  failureCode?: string | null;
  failureMessage?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface ScheduleRunPage {
  content: ScheduleRunDto[];
  totalElements?: number;
  totalPages?: number;
  number?: number;
  size?: number;
  page?: {
    number: number;
    size: number;
    totalElements: number;
    totalPages: number;
  };
}

export interface CreateScheduleRequest {
  propertyId: number;
  sceneId: number;
  name: string;
  description?: string | null;
  iconKey?: string | null;
  enabled?: boolean;
  timezone: string;
  recurrenceType: ScheduleRecurrenceType;
  localTime: string;
  startDate: string;
  endDate?: string | null;
  daysOfWeek?: ScheduleDayOfWeek[];
}

export interface UpdateScheduleRequest extends CreateScheduleRequest {
  version: number;
}

export interface ScheduleChangedEvent {
  scheduleId: number;
  propertyId: number;
  name?: string;
  enabled?: boolean;
  nextRunAt?: string | null;
  lastRunAt?: string | null;
  version?: number;
  updatedAt?: string | null;
  archivedAt?: string | null;
}

export interface ScheduleRunChangedEvent {
  scheduleRunId: number;
  scheduleId: number;
  scheduleName?: string | null;
  propertyId: number;
  propertyName?: string | null;
  plannedAt: string;
  claimedAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  status: ScheduleRunStatus;
  sceneExecutionId?: number | null;
  failureCode?: string | null;
  failureMessage?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}
