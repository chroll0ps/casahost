import { apiClient } from '../api/client';
import { activityService } from '../services/activity-service';
import { activityKeys } from '../state/activity-keys';

describe('canonical Activity service', () => {
  afterEach(() => jest.restoreAllMocks());

  it('M7-R3-ACT-01 requests a property-scoped page with the selected category and limit', async () => {
    const response = { items: [], nextCursor: null, hasMore: false };
    const get = jest.spyOn(apiClient, 'get').mockResolvedValue(response);

    await activityService.getActivityPage(42, { category: 'DEVICE', limit: 5 });

    expect(get).toHaveBeenCalledWith('/api/owner/properties/42/activity', {
      params: { category: 'DEVICE', limit: 5 },
    });
  });

  it('M7-R3-ACT-02 forwards opaque cursors without decoding or rewriting', async () => {
    const response = { items: [], nextCursor: null, hasMore: false };
    const get = jest.spyOn(apiClient, 'get').mockResolvedValue(response);
    const cursor = 'eyJjcmVhdGVkQXQiOiIyMDI2LTA5LTEyVDEyOjAwOjAwWiIsImlkIjoxfQ==';

    await activityService.getActivityPage(42, { category: 'ALL', limit: 5, cursor });

    expect(get).toHaveBeenCalledWith('/api/owner/properties/42/activity', {
      params: { category: 'ALL', limit: 5, cursor },
    });
  });

  it('M7-R3-ACT-03 requests detail through the canonical activity key', async () => {
    const get = jest.spyOn(apiClient, 'get').mockResolvedValue({ activityKey: 'DEVICE:7' });

    await activityService.getActivityDetail(42, 'SCENE:7/summary');

    expect(get).toHaveBeenCalledWith('/api/owner/properties/42/activity/SCENE%3A7%2Fsummary');
  });

  it('M7-R3-ACT-04 keeps feed and detail caches isolated by property and category', () => {
    expect(activityKeys.all).toEqual(['owner', 'activity']);
    expect(activityKeys.feed(4, 'DEVICE')).toEqual(['owner', 'activity', 'property', 4, 'feed', 'DEVICE']);
    expect(activityKeys.feed(5, 'DEVICE')).not.toEqual(activityKeys.feed(4, 'DEVICE'));
    expect(activityKeys.feed(4, 'DEVICE')).not.toEqual(activityKeys.feed(4, 'SCENE'));
    expect(activityKeys.detail(4, 'DEVICE:7')).not.toEqual(activityKeys.detail(5, 'DEVICE:7'));
  });
});
