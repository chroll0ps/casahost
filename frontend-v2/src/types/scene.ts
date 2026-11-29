export interface SceneAction {
  id?: string;
  deviceId: string;
  deviceKey?: string;
  deviceDisplayName?: string;
  deviceType?: string;
  roomId?: string | null;
  capabilityCode: string;
  parameters: Record<string, unknown>;
  executionOrder: number;
  enabled: boolean;
}

export interface SceneSummary {
  id: string;
  propertyId: string;
  propertyName: string;
  name: string;
  description?: string | null;
  iconKey?: string | null;
  active: boolean;
  version: number;
  actionCount: number;
  enabledActionCount: number;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface SceneDetail extends SceneSummary {
  actions: SceneAction[];
}

export interface SceneRequestAction {
  deviceId: number;
  capabilityCode: string;
  parameters: Record<string, unknown>;
  executionOrder: number;
  enabled: boolean;
}

export interface CreateSceneRequest {
  propertyId: number;
  name: string;
  description?: string;
  iconKey?: string;
  active: boolean;
  actions: SceneRequestAction[];
}

export interface UpdateSceneRequest extends CreateSceneRequest {
  version: number;
}
