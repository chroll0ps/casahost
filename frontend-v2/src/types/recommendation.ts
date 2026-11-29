export type RecommendationType = 'SCHEDULE_OPPORTUNITY';

export type RecommendationStatus =
  | 'GENERATED'
  | 'PRESENTED'
  | 'ACCEPTED'
  | 'DISMISSED'
  | 'EXPIRED'
  | 'SUPERSEDED'
  | 'IGNORED';

export type RecommendationExplanation = Record<string, string | number | boolean>;

/** The deliberately small projection exposed by the Spring Owner API. */
export interface OwnerRecommendation {
  id: string;
  type: RecommendationType;
  titleKey?: string | null;
  /** Optional owner-safe display title when the Spring projection provides it. */
  title?: string | null;
  deviceId?: string | null;
  roomId?: string | null;
  capability?: string | null;
  normalizedAction?: string | null;
  normalizedValue?: string | null;
  suggestedLocalTime?: string | null;
  explanation?: RecommendationExplanation | null;
  status: RecommendationStatus;
  generatedAt?: string | null;
  expiresAt?: string | null;
  acceptedAt?: string | null;
  dismissedAt?: string | null;
  scheduleId?: string | null;
}

export type RecommendationScheduleRequest = {
  sceneId: number;
  name: string;
  timezone: string;
  recurrenceType: 'ONCE' | 'DAILY' | 'WEEKDAYS' | 'WEEKENDS' | 'CUSTOM_DAYS';
  localTime: string;
  startDate: string;
  endDate?: string;
  daysOfWeek?: string[];
};
