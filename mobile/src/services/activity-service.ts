import { apiClient } from '../api/client';
import { OwnerActivityDetailResponse, OwnerActivityPageResponse } from '../types/activity';

export type ActivityFeedCategory = 'ALL' | 'DEVICE' | 'SCENE' | 'AUTOMATION' | 'SCHEDULE';

export interface ActivityPageParams {
  category?: ActivityFeedCategory;
  /** Opaque server cursor.  It must be forwarded byte-for-byte. */
  cursor?: string | null;
  limit?: number;
}

/** API access for the canonical, property-scoped Owner Activity projection. */
export class ActivityService {
  async getActivityPage(
    propertyId: number,
    params: ActivityPageParams = {}
  ): Promise<OwnerActivityPageResponse> {
    const query: Record<string, string | number> = {
      category: params.category ?? 'ALL',
      limit: params.limit ?? 20,
    };
    // Do not decode, trim, or otherwise interpret the cursor.  Omitting it
    // for the first page also avoids sending an accidental empty cursor.
    if (params.cursor != null) query.cursor = params.cursor;
    return apiClient.get<OwnerActivityPageResponse>(
      `/api/owner/properties/${propertyId}/activity`,
      { params: query }
    );
  }

  async getActivityDetail(propertyId: number, activityKey: string): Promise<OwnerActivityDetailResponse> {
    return apiClient.get<OwnerActivityDetailResponse>(
      `/api/owner/properties/${propertyId}/activity/${encodeURIComponent(activityKey)}`
    );
  }
}

export const activityService = new ActivityService();
