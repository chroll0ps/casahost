import { apiClient } from '../api/client';
import { recommendationService } from '../services/recommendation-service';

jest.mock('../api/client', () => {
  const actual = jest.requireActual('../api/client');
  return { ...actual, apiClient: { get: jest.fn(), post: jest.fn() } };
});

describe('Owner recommendation API contract', () => {
  const get = apiClient.get as jest.Mock;
  const post = apiClient.post as jest.Mock;

  beforeEach(() => jest.clearAllMocks());

  it('uses Spring Owner routes and never a model-service route', async () => {
    get.mockResolvedValueOnce([]);
    await recommendationService.list(7);
    expect(get).toHaveBeenCalledWith('/api/owner/properties/7/recommendations');
    expect(String(get.mock.calls[0][0])).not.toMatch(/fastapi|internal\/v1|mlflow/i);
  });

  it('keeps presentation, acceptance, and dismissal explicit', async () => {
    post.mockResolvedValue({ status: 'PRESENTED' });
    await recommendationService.presented(7, 9);
    await recommendationService.accept(7, 9, { sceneId: 3, name: 'Evening routine', timezone: 'Africa/Casablanca', recurrenceType: 'DAILY', localTime: '19:00', startDate: '2026-09-17' });
    await recommendationService.dismiss(7, 10);
    expect(post.mock.calls[0][0]).toBe('/api/owner/properties/7/recommendations/9/presented');
    expect(post.mock.calls[1][0]).toBe('/api/owner/properties/7/recommendations/9/accept');
    expect(post.mock.calls[2][0]).toBe('/api/owner/properties/7/recommendations/10/dismiss');
  });
});
