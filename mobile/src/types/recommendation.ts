export type RecommendationType = 'SCHEDULE_OPPORTUNITY';
export type RecommendationStatus = 'GENERATED' | 'PRESENTED' | 'ACCEPTED' | 'DISMISSED' | 'EXPIRED' | 'SUPERSEDED' | 'IGNORED';

export interface OwnerRecommendation {
  id: number;
  type: RecommendationType;
  titleKey?: string | null;
  deviceId?: number | null;
  roomId?: number | null;
  capability?: string | null;
  normalizedAction?: string | null;
  normalizedValue?: string | null;
  suggestedLocalTime?: string | null;
  explanation?: Record<string, string | number | boolean> | null;
  status: RecommendationStatus;
  generatedAt?: string | null;
  expiresAt?: string | null;
  acceptedAt?: string | null;
  dismissedAt?: string | null;
  scheduleId?: number | null;
}

export interface RecommendationScheduleRequest {
  sceneId: number;
  name: string;
  timezone: string;
  recurrenceType: 'ONCE' | 'DAILY' | 'WEEKDAYS' | 'WEEKENDS' | 'CUSTOM_DAYS';
  localTime: string;
  startDate: string;
  endDate?: string;
  daysOfWeek?: string[];
}
