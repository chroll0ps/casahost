export type SceneExecutionStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'SUCCESS'
  | 'FAILED'
  | 'PARTIAL_FAILURE';

export type SceneActionStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'SUCCESS'
  | 'FAILED'
  | 'REJECTED'
  | 'TIMEOUT'
  | 'SKIPPED';

export interface SceneExecutionAction {
  executionActionId: string;
  deviceId: string;
  deviceKey: string;
  deviceDisplayName: string;
  deviceType?: string;
  roomId?: string | null;
  capabilityCode: string;
  parameters: Record<string, unknown>;
  executionOrder: number;
  status: SceneActionStatus;
  requestId?: string | null;
  failureCode?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
}

export interface SceneExecution {
  executionId: string;
  sceneId: string;
  sceneName: string;
  propertyId: string;
  requestedByUserId?: string | null;
  status: SceneExecutionStatus;
  totalActions: number;
  completedActions: number;
  failedActions: number;
  startedAt?: string | null;
  completedAt?: string | null;
  failureCode?: string | null;
  failureMessage?: string | null;
  actions: SceneExecutionAction[];
}

export interface SceneExecutionSummary {
  executionId: string;
  sceneId: string;
  sceneName: string;
  propertyId: string;
  status: SceneExecutionStatus;
  totalActions: number;
  completedActions: number;
  failedActions: number;
  requestedByUserId?: string | null;
  requestedByDisplayName?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  failureCode?: string | null;
}

export interface SceneExecutionHistoryPage {
  content: SceneExecutionSummary[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
  first: boolean;
  last: boolean;
  numberOfElements: number;
  empty: boolean;
}

export interface SceneExecutionHistoryParams {
  propertyId?: string;
  sceneId?: string;
  status?: SceneExecutionStatus;
  page?: number;
  limit?: number;
}
