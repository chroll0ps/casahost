import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiSceneExecutionRepository } from './ApiSceneExecutionRepository';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));

vi.mock('@/lib/api/client', () => ({
  ApiError: class ApiError extends Error {
    readonly status: number;
    readonly details: unknown;
    constructor(message: string, status: number, details?: unknown) {
      super(message);
      this.status = status;
      this.details = details;
    }
  },
  apiFetch,
  extractApiData: (body: unknown) => body,
}));

describe('ApiSceneExecutionRepository', () => {
  beforeEach(() => apiFetch.mockReset());

  it('maps the Spring history page and clamps the requested page size', async () => {
    apiFetch.mockResolvedValue({
      content: [{
        executionId: 900,
        sceneId: 31,
        sceneName: 'Good Night',
        propertyId: 77,
        status: 'SUCCESS',
        totalActions: 1,
        completedActions: 1,
        failedActions: 0,
        requestedByDisplayName: 'Owner',
      }],
      totalElements: 1,
      totalPages: 1,
      size: 100,
      number: 0,
      first: true,
      last: true,
      numberOfElements: 1,
      empty: false,
    });

    const page = await new ApiSceneExecutionRepository().list({ propertyId: '77', limit: 999 });

    expect(apiFetch).toHaveBeenCalledWith('/api/owner/scene-executions?propertyId=77&page=0&limit=100');
    expect(page.content[0]).toEqual(expect.objectContaining({
      executionId: '900', propertyId: '77', status: 'SUCCESS', requestedByDisplayName: 'Owner',
    }));
  });

  it('surfaces malformed history responses instead of silently fabricating an empty page', async () => {
    apiFetch.mockResolvedValue({ unexpected: true });

    await expect(new ApiSceneExecutionRepository().list()).rejects.toThrow(
      'Backend returned an invalid scene execution history page.',
    );
  });
});
