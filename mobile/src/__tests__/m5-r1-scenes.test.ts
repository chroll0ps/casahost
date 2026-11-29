import { sceneService } from '../services/scene-service';
import { apiClient } from '../api/client';
import { sceneKeys } from '../state/scene-keys';

jest.mock('../api/client', () => {
  const actual = jest.requireActual('../api/client');
  return {
    ...actual,
    apiClient: {
      get: jest.fn(),
      post: jest.fn(),
      put: jest.fn(),
      delete: jest.fn(),
    },
  };
});

const mockGet = apiClient.get as jest.Mock;
const mockPost = apiClient.post as jest.Mock;
const mockPut = apiClient.put as jest.Mock;
const mockDelete = apiClient.delete as jest.Mock;

describe('M5-R1 authoritative Scenes contract', () => {
  beforeEach(() => jest.clearAllMocks());

  it('uses the selected property for Scene listing', async () => {
    mockGet.mockResolvedValue([]);
    await sceneService.getScenesForProperty(24);
    expect(mockGet).toHaveBeenCalledWith('/api/owner/scenes', {
      params: { propertyId: 24, active: true },
    });
  });

  it('keeps Scene query keys property-scoped', () => {
    expect(sceneKeys.byProperty(4)).not.toEqual(sceneKeys.byProperty(5));
    expect(sceneKeys.detail(4, 10)).not.toEqual(sceneKeys.detail(5, 10));
  });

  it('sends one explicit Idempotency-Key and normalizes legacy response aliases at the boundary', async () => {
    mockPost.mockResolvedValue({ executionId: 7, sceneId: 3, propertyId: 24, status: 'COMPLETED' });
    const result = await sceneService.executeScene(3, 'intent-7');
    expect(mockPost).toHaveBeenCalledWith(
      '/api/owner/scenes/3/execute',
      undefined,
      { headers: { 'Idempotency-Key': 'intent-7' } }
    );
    expect(result.status).toBe('SUCCESS');
  });

  it('rejects a Scene detail returned for a different property', async () => {
    mockGet.mockResolvedValue({ id: 9, propertyId: 99, name: 'Private scene', actions: [] });
    await expect(sceneService.getSceneForProperty(24, 9)).rejects.toThrow(
      'The selected scene is not available for this property.'
    );
  });

  it('creates a new scene with actions payload', async () => {
    const payload = {
      propertyId: 24,
      name: 'Evening Ambiance',
      description: 'Dim living room lights and set AC',
      iconKey: 'sunset',
      actions: [
        { deviceId: 101, capabilityCode: 'light.dim', parameters: { power: 'ON', brightness: 40 }, executionOrder: 1 },
      ],
    };
    mockPost.mockResolvedValue({ id: 88, ...payload, active: true });
    const result = await sceneService.createScene(payload);
    expect(mockPost).toHaveBeenCalledWith('/api/owner/scenes', payload);
    expect(result.id).toBe(88);
  });

  it('updates an existing scene with optimistic version lock', async () => {
    const updatePayload = {
      propertyId: 24,
      name: 'Evening Glow',
      description: 'Updated ambiance',
      iconKey: 'moon',
      version: 3,
      actions: [],
    };
    mockPut.mockResolvedValue({ id: 88, ...updatePayload, version: 4 });
    const result = await sceneService.updateScene(88, updatePayload);
    expect(mockPut).toHaveBeenCalledWith('/api/owner/scenes/88', updatePayload);
    expect(result.version).toBe(4);
  });

  it('deletes a scene by id', async () => {
    mockDelete.mockResolvedValue(undefined);
    await sceneService.deleteScene(88);
    expect(mockDelete).toHaveBeenCalledWith('/api/owner/scenes/88');
  });

  it('fetches scene execution history with filters', async () => {
    mockGet.mockResolvedValue({ content: [], totalElements: 0, totalPages: 1 });
    await sceneService.getSceneExecutionsForProperty(24, { sceneId: 88, limit: 10 });
    expect(mockGet).toHaveBeenCalledWith('/api/owner/scene-executions', {
      params: { propertyId: 24, sceneId: 88, limit: 10 },
    });
  });
});
