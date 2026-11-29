export type ScheduleRecurrenceType = 'ONCE' | 'DAILY' | 'WEEKDAYS' | 'WEEKENDS' | 'CUSTOM_DAYS';

/** Payload accepted by the owner schedule create endpoint. */
export interface CreateScheduleRequest {
  propertyId: number;
  sceneId: number;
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
}

/** Schedule replacement payload. The backend uses version for optimistic locking. */
export interface UpdateScheduleRequest extends CreateScheduleRequest {
  version: number;
}

export interface Schedule {
  id: string;
  propertyId: string;
  propertyName: string;
  sceneId: string;
  sceneName: string;
  sceneIconKey?: string | null;
  sceneActionCount: number;
  name: string;
  description?: string | null;
  iconKey?: string | null;
  enabled: boolean;
  timezone: string;
  recurrenceType: ScheduleRecurrenceType;
  localTime: string;
  startDate: string;
  endDate?: string | null;
  daysOfWeek: string[];
  nextRunAt?: string | null;
  lastRunAt?: string | null;
  version: number;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export type ScheduleRunStatus = 'PENDING' | 'CLAIMED' | 'TRIGGERED' | 'SUCCESS' | 'FAILED' | 'SKIPPED';

export interface ScheduleRun {
  id: string;
  scheduleId: string;
  scheduleName: string;
  propertyId: string;
  propertyName: string;
  plannedAt: string;
  claimedAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  status: ScheduleRunStatus;
  sceneExecutionId?: string | null;
  failureCode?: string | null;
  failureMessage?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface ScheduleRunHistoryPage {
  content: ScheduleRun[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
  first: boolean;
  last: boolean;
  numberOfElements: number;
  empty: boolean;
}

export interface ScheduleRunHistoryParams {
  propertyId?: string;
  scheduleId?: string;
  status?: ScheduleRunStatus;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}
