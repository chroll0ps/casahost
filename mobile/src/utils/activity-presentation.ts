import { ActivityCategory, ActivityOrigin, ActivityOutcome } from '../types/activity';

export type ActivityIconName = 'device' | 'scene' | 'automation' | 'schedule';

export function activityCategoryLabel(category: ActivityCategory): string {
  switch (category) {
    case 'DEVICE': return 'Device';
    case 'SCENE': return 'Scene';
    case 'AUTOMATION': return 'Automation';
    case 'SCHEDULE': return 'Schedule';
  }
}

export function activityCategoryIcon(category: ActivityCategory): ActivityIconName {
  switch (category) {
    case 'DEVICE': return 'device';
    case 'SCENE': return 'scene';
    case 'AUTOMATION': return 'automation';
    case 'SCHEDULE': return 'schedule';
  }
}

export function activityOriginLabel(origin: ActivityOrigin): string {
  switch (origin) {
    case 'MANUAL': return 'Manual';
    case 'AUTOMATION': return 'Automation';
    case 'SCHEDULE': return 'Schedule';
    case 'SYSTEM': return 'System';
  }
}

export function activityOutcomeLabel(outcome: ActivityOutcome): string {
  switch (outcome) {
    case 'RUNNING': return 'In progress';
    case 'COMPLETED': return 'Completed';
    case 'PARTIAL': return 'Partially completed';
    case 'FAILED': return 'Failed';
    case 'SKIPPED': return 'Skipped';
  }
}

export function activityOutcomeTone(outcome: ActivityOutcome): { color: string; backgroundColor: string } {
  switch (outcome) {
    case 'FAILED': return { color: '#EF4444', backgroundColor: '#FEF2F2' };
    case 'PARTIAL': return { color: '#F59E0B', backgroundColor: '#FFFBEB' };
    case 'RUNNING': return { color: '#3B82F6', backgroundColor: '#EFF6FF' };
    case 'SKIPPED': return { color: '#717784', backgroundColor: '#F3F4F6' };
    case 'COMPLETED': return { color: '#20B15A', backgroundColor: '#ECFDF5' };
  }
}
