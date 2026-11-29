import { OwnerActivityActionResponse, OwnerActivityDetailResponse, ActivityOutcome } from '../types/activity';

export const detailOutcomeLabel = (outcome: ActivityOutcome): string => ({
  RUNNING: 'Running', COMPLETED: 'Completed', PARTIAL: 'Partially completed', FAILED: 'Failed', SKIPPED: 'Skipped',
})[outcome] ?? 'Unavailable';

export function detailDate(value?: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

export function detailDuration(milliseconds?: number | null): string | null {
  if (milliseconds == null || !Number.isFinite(milliseconds) || milliseconds < 0) return null;
  if (milliseconds < 60000) return `${Number((milliseconds / 1000).toFixed(1))} sec`;
  const seconds = Math.floor(milliseconds / 1000);
  return seconds < 3600 ? `${Math.floor(seconds / 60)} min${seconds % 60 ? ` ${seconds % 60} sec` : ''}`
    : `${Math.floor(seconds / 3600)} hr${Math.floor(seconds % 3600 / 60) ? ` ${Math.floor(seconds % 3600 / 60)} min` : ''}`;
}

// Canonical server wording is already sanitized. This allowlist also prevents
// unexpected older server diagnostics from entering the historical explanation.
const safeFailureCopy = new Set([
  'Command timed out.', 'Controller unavailable.', 'Device unavailable.', "Scene couldn't complete.",
  "Automation couldn't complete.", "Schedule couldn't complete.", "Activity couldn't complete.",
]);
export function detailFailure(message?: string | null): string | null {
  if (!message) return null;
  return safeFailureCopy.has(message) ? message : "Activity couldn't complete.";
}

export function detailActionResult(action: OwnerActivityActionResponse): string {
  const results: Record<string, string> = {
    Running: 'Running', Completed: 'Completed', Failed: 'Failed', 'Timed out': 'Timed out',
    "Couldn't run": "Couldn't run", Rejected: 'Rejected', Skipped: 'Skipped',
    RUNNING: 'Running', COMPLETED: 'Completed', SUCCESS: 'Completed', FAILED: 'Failed',
    TIMEOUT: 'Timed out', REJECTED: 'Rejected', SKIPPED: 'Skipped',
  };
  return action.resultLabel && results[action.resultLabel] ? results[action.resultLabel] : detailOutcomeLabel(action.outcome);
}

export function detailActionCount(detail: OwnerActivityDetailResponse): string | null {
  const total = detail.actionCount;
  const complete = detail.completedActionCount;
  if (total == null || !Number.isInteger(total) || total < 0) return null;
  if (complete != null && Number.isInteger(complete) && complete >= 0 && complete <= total) return `${complete} of ${total} actions completed`;
  return `${total} ${total === 1 ? 'action' : 'actions'}`;
}

export function detailSource(detail: OwnerActivityDetailResponse, propertyId: number) {
  // Only an explicit same-property canonical relationship permits navigation.
  // Never infer identity/category from the opaque activityKey.
  if (detail.propertyId !== propertyId || !Number.isSafeInteger(detail.relatedResourceId) || (detail.relatedResourceId ?? 0) <= 0
      || detail.relatedResourceType !== detail.category) return null;
  return { type: detail.category, id: detail.relatedResourceId! };
}
