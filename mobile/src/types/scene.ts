/** CASAHOST Owner Mobile — authoritative Scene contracts. */

export interface SceneSummaryDto {
  id: number;
  propertyId: number;
  propertyName?: string | null;
  name: string;
  description?: string | null;
  iconKey?: string | null;
  active: boolean;
  version?: number;
  actionCount?: number;
  enabledActionCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export type SceneDeviceType = string;
export type SceneCapabilityCode = string;

export interface SceneActionDto {
  id: number;
  deviceId: number;
  deviceKey?: string | null;
  deviceDisplayName?: string | null;
  roomId?: number | null;
  deviceType?: SceneDeviceType | null;
  capabilityCode: SceneCapabilityCode;
  parameters?: unknown;
  executionOrder: number;
  enabled: boolean;
}

export interface SceneDetailDto extends SceneSummaryDto {
  actions: SceneActionDto[];
}

export type SceneExecutionStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'SUCCESS'
  | 'FAILED'
  | 'PARTIAL_FAILURE';

export type SceneExecutionActionStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'SUCCESS'
  | 'FAILED'
  | 'REJECTED'
  | 'TIMEOUT'
  | 'SKIPPED';

export interface SceneExecutionActionDto {
  executionActionId: number;
  deviceId: number;
  deviceKey?: string | null;
  deviceName?: string | null;
  deviceDisplayName?: string | null;
  deviceType?: SceneDeviceType | null;
  roomId?: number | null;
  capabilityCode: SceneCapabilityCode;
  parameters?: unknown;
  executionOrder: number;
  status: SceneExecutionActionStatus;
  requestId?: string | null;
  failureCode?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
}

export interface SceneExecutionDto {
  executionId: number;
  sceneId: number;
  sceneName?: string | null;
  propertyId: number;
  requestedByUserId?: number | null;
  status: SceneExecutionStatus;
  totalActions: number;
  completedActions: number;
  failedActions: number;
  startedAt?: string | null;
  completedAt?: string | null;
  requestedAt?: string | null;
  failureCode?: string | null;
  failureMessage?: string | null;
  actions: SceneExecutionActionDto[];
}

export interface SceneExecutionSummaryDto {
  executionId: number;
  sceneId: number;
  sceneName?: string | null;
  propertyId: number;
  requestedByUserId?: number | null;
  requestedByDisplayName?: string | null;
  status: SceneExecutionStatus;
  totalActions: number;
  completedActions: number;
  failedActions: number;
  requestedAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  failureCode?: string | null;
}

export interface SceneExecutionChangedEvent {
  sceneId: number;
  sceneName?: string | null;
  executionId: number;
  propertyId: number;
  status: SceneExecutionStatus;
  totalActions: number;
  completedActions: number;
  failedActions: number;
  currentAction?: SceneExecutionActionDto | null;
  failureCode?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
}

export interface PageResponse<T> {
  content: T[];
  page?: {
    number: number;
    size: number;
    totalElements: number;
    totalPages: number;
  };
  totalElements?: number;
  totalPages?: number;
  number?: number;
  size?: number;
}

export interface SceneActionRequest {
  deviceId: number;
  capabilityCode: string;
  parameters?: unknown;
  executionOrder: number;
  enabled?: boolean;
}

export interface CreateSceneRequest {
  propertyId: number;
  name: string;
  description?: string | null;
  iconKey?: string | null;
  active?: boolean;
  actions: SceneActionRequest[];
}

export interface UpdateSceneRequest {
  propertyId: number;
  name: string;
  description?: string | null;
  iconKey?: string | null;
  active?: boolean;
  version: number;
  actions: SceneActionRequest[];
}
