/** CASAHOST Owner Mobile — typed Scene API service. */

import { apiClient } from '../api/client';
import {
  PageResponse,
  SceneDetailDto,
  SceneExecutionDto,
  SceneExecutionSummaryDto,
  SceneSummaryDto,
  CreateSceneRequest,
  UpdateSceneRequest,
} from '../types/scene';

function normalizeExecutionStatus(value: unknown): SceneExecutionDto['status'] {
  if (value === 'EXECUTING') return 'RUNNING';
  if (value === 'COMPLETED') return 'SUCCESS';
  if (value === 'PENDING' || value === 'RUNNING' || value === 'SUCCESS' || value === 'FAILED' || value === 'PARTIAL_FAILURE') {
    return value;
  }
  return 'PENDING';
}

function normalizeExecutionResponse(response: SceneExecutionDto): SceneExecutionDto {
  return { ...response, status: normalizeExecutionStatus(response.status) };
}

export interface SceneExecutionListParams {
  sceneId?: number;
  status?: string;
  page?: number;
  limit?: number;
}

export class SceneService {
  async getScenesForProperty(propertyId: number): Promise<SceneSummaryDto[]> {
    return await apiClient.get<SceneSummaryDto[]>('/api/owner/scenes', {
      params: { propertyId, active: true },
    });
  }

  async getScene(sceneId: number): Promise<SceneDetailDto> {
    return await apiClient.get<SceneDetailDto>(`/api/owner/scenes/${sceneId}`);
  }

  async getSceneForProperty(propertyId: number, sceneId: number): Promise<SceneDetailDto> {
    const scene = await this.getScene(sceneId);
    if (scene.propertyId !== propertyId) {
      throw new Error('The selected scene is not available for this property.');
    }
    return scene;
  }

  async createScene(request: CreateSceneRequest): Promise<SceneDetailDto> {
    return await apiClient.post<SceneDetailDto>('/api/owner/scenes', request);
  }

  async updateScene(sceneId: number, request: UpdateSceneRequest): Promise<SceneDetailDto> {
    return await apiClient.put<SceneDetailDto>(`/api/owner/scenes/${sceneId}`, request);
  }

  async deleteScene(sceneId: number): Promise<void> {
    await apiClient.delete<void>(`/api/owner/scenes/${sceneId}`);
  }

  async executeScene(sceneId: number, idempotencyKey: string): Promise<SceneExecutionDto> {
    const response = await apiClient.post<SceneExecutionDto>(
      `/api/owner/scenes/${sceneId}/execute`,
      undefined,
      { headers: { 'Idempotency-Key': idempotencyKey } }
    );
    return normalizeExecutionResponse(response);
  }

  async getSceneExecutionsForProperty(
    propertyId: number,
    params: SceneExecutionListParams = {}
  ): Promise<PageResponse<SceneExecutionSummaryDto>> {
    return await apiClient.get<PageResponse<SceneExecutionSummaryDto>>('/api/owner/scene-executions', {
      params: { propertyId, ...params },
    });
  }

  async getSceneExecution(executionId: number): Promise<SceneExecutionDto> {
    return await apiClient.get<SceneExecutionDto>(`/api/owner/scene-executions/${executionId}`);
  }

  async getSceneExecutionForProperty(propertyId: number, executionId: number): Promise<SceneExecutionDto> {
    const execution = await this.getSceneExecution(executionId);
    if (execution.propertyId !== propertyId) {
      throw new Error('The selected execution is not available for this property.');
    }
    return execution;
  }
}

export const sceneService = new SceneService();
