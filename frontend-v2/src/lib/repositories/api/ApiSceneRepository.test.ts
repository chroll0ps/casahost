import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiSceneRepository } from './ApiSceneRepository';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/lib/api/client', () => ({
  ApiError: class ApiError extends Error { readonly status: number; readonly details: unknown; constructor(message: string, status: number, details?: unknown) { super(message); this.status = status; this.details = details; } },
  apiFetch,
  extractApiArray: (body: unknown) => body,
  extractApiData: (body: unknown) => body,
}));

describe('ApiSceneRepository', () => {
  beforeEach(() => apiFetch.mockReset());

  it('maps real scene summaries and sends supported action payloads', async () => {
    apiFetch.mockResolvedValueOnce([{ id: 7, propertyId: 11, propertyName: 'Villa North', name: 'Evening', active: true, version: 3, actionCount: 2, enabledActionCount: 1 }]);
    const repository = new ApiSceneRepository();
    const scenes = await repository.list({ propertyId: '11', q: 'evening', active: true });
    expect(scenes[0]).toEqual(expect.objectContaining({ id: '7', propertyId: '11', name: 'Evening', version: 3 }));
    apiFetch.mockResolvedValueOnce({ id: 7, propertyId: 11, propertyName: 'Villa North', name: 'Evening', active: true, version: 3, actions: [{ id: 1, deviceId: 12, deviceDisplayName: 'Light', capabilityCode: 'SET_BRIGHTNESS', parameters: '{"brightness":50}', executionOrder: 2, enabled: true }, { id: 2, deviceId: 13, deviceDisplayName: 'Curtain', capabilityCode: 'CLOSE', executionOrder: 1, enabled: true }] });
    const detail = await repository.get('7');
    expect(detail.actions.map((action) => action.executionOrder)).toEqual([1, 2]);
    expect(detail.actions[1].parameters).toEqual({ brightness: 50 });
    apiFetch.mockResolvedValueOnce({ id: 7, propertyId: 11, propertyName: 'Villa North', name: 'Evening', active: true, version: 4, actions: [] });
    await repository.create({ propertyId: 11, name: 'Evening', active: true, actions: [{ deviceId: 12, capabilityCode: 'TURN_ON', parameters: {}, executionOrder: 1, enabled: true }] });
    expect(apiFetch).toHaveBeenLastCalledWith('/api/owner/scenes', expect.objectContaining({ method: 'POST', body: expect.stringContaining('"deviceId":12') }));
  });

  it('maps 202 execute response and carries idempotency key', async () => {
    apiFetch.mockResolvedValue({
      executionId: 99,
      sceneId: 7,
      sceneName: 'Evening',
      propertyId: 11,
      requestedByUserId: 4,
      status: 'PENDING',
      totalActions: 1,
      completedActions: 0,
      failedActions: 0,
      actions: [{
        executionActionId: 201,
        deviceId: 12,
        deviceKey: 'light-12',
        deviceDisplayName: 'Hall Light',
        capabilityCode: 'TURN_ON',
        parameters: {},
        executionOrder: 1,
        status: 'PENDING',
      }],
    });
    const result = await new ApiSceneRepository().execute('7', 'key-7');
    expect(result).toEqual(expect.objectContaining({
      executionId: '99', sceneId: '7', propertyId: '11', status: 'PENDING',
      actions: [expect.objectContaining({ executionActionId: '201', deviceId: '12' })],
    }));
    expect(apiFetch).toHaveBeenCalledWith('/api/owner/scenes/7/execute', expect.objectContaining({ method: 'POST', headers: { 'Idempotency-Key': 'key-7' } }));
  });
});
