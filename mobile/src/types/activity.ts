/**
 * CASAHOST Owner Mobile — canonical Activity read model.
 *
 * These types intentionally mirror the safe Owner projections exposed by
 * the Spring Activity API.  Source-domain identifiers and raw payloads are
 * not displayed by the Dashboard, but are retained here where the API
 * contract includes them for later detail views.
 */

export type ActivityCategory = 'DEVICE' | 'SCENE' | 'AUTOMATION' | 'SCHEDULE';
export type ActivityOrigin = 'MANUAL' | 'AUTOMATION' | 'SCHEDULE' | 'SYSTEM';
export type ActivityOutcome = 'RUNNING' | 'COMPLETED' | 'PARTIAL' | 'FAILED' | 'SKIPPED';

export interface OwnerActivitySummaryResponse {
  activityKey: string;
  category: ActivityCategory;
  origin: ActivityOrigin;
  outcome: ActivityOutcome;
  title: string;
  summary?: string | null;
  occurredAt?: string | null;
  actorLabel?: string | null;
  propertyId?: number | null;
  propertyName?: string | null;
  contextLabel?: string | null;
  relatedResourceType?: string | null;
  relatedResourceId?: number | null;
  relatedResourceName?: string | null;
  iconKey?: string | null;
  actionCount?: number | null;
  completedActionCount?: number | null;
}

export interface OwnerActivityActionResponse {
  deviceName?: string | null;
  roomName?: string | null;
  actionLabel?: string | null;
  resultLabel?: string | null;
  outcome: ActivityOutcome;
  startedAt?: string | null;
  completedAt?: string | null;
  safeFailureMessage?: string | null;
}

export interface OwnerActivityDetailResponse {
  activityKey: string;
  category: ActivityCategory;
  origin: ActivityOrigin;
  outcome: ActivityOutcome;
  title: string;
  description?: string | null;
  occurredAt?: string | null;
  plannedAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  durationMs?: number | null;
  actorLabel?: string | null;
  propertyId?: number | null;
  propertyName?: string | null;
  roomName?: string | null;
  deviceName?: string | null;
  sceneName?: string | null;
  automationName?: string | null;
  scheduleName?: string | null;
  triggerSummary?: string | null;
  failureMessage?: string | null;
  actionCount?: number | null;
  completedActionCount?: number | null;
  actions?: OwnerActivityActionResponse[] | null;
  relatedResourceType?: string | null;
  relatedResourceId?: number | null;
  relatedResourceName?: string | null;
  iconKey?: string | null;
}

export interface OwnerActivityPageResponse {
  items: OwnerActivitySummaryResponse[];
  nextCursor?: string | null;
  hasMore: boolean;
}
