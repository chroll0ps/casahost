import { apiFetch, extractApiArray, extractApiData } from '@/lib/api/client';
import { OwnerRecommendation, RecommendationScheduleRequest } from '@/types/recommendation';
import { IRecommendationRepository } from '../interfaces';

type RawRecommendation = Omit<OwnerRecommendation, 'id' | 'deviceId' | 'roomId' | 'scheduleId'> & {
  id: number | string;
  deviceId?: number | string | null;
  roomId?: number | string | null;
  scheduleId?: number | string | null;
};

function normalize(raw: RawRecommendation): OwnerRecommendation {
  return {
    ...raw,
    id: String(raw.id),
    deviceId: raw.deviceId == null ? null : String(raw.deviceId),
    roomId: raw.roomId == null ? null : String(raw.roomId),
    scheduleId: raw.scheduleId == null ? null : String(raw.scheduleId),
    explanation: raw.explanation ?? {},
  };
}

export class ApiRecommendationRepository implements IRecommendationRepository {
  async list(propertyId: string): Promise<OwnerRecommendation[]> {
    const body = await apiFetch<unknown>(`/api/owner/properties/${encodeURIComponent(propertyId)}/recommendations`);
    return extractApiArray<RawRecommendation>(body).map(normalize);
  }

  async get(propertyId: string, recommendationId: string): Promise<OwnerRecommendation> {
    const body = await apiFetch<unknown>(`/api/owner/properties/${encodeURIComponent(propertyId)}/recommendations/${encodeURIComponent(recommendationId)}`);
    return normalize(extractApiData<RawRecommendation>(body));
  }

  async presented(propertyId: string, recommendationId: string, presentationContextVersion = 'owner-web-r14-v1'): Promise<void> {
    await apiFetch(`/api/owner/properties/${encodeURIComponent(propertyId)}/recommendations/${encodeURIComponent(recommendationId)}/presented`, {
      method: 'POST',
      body: JSON.stringify({ presentationContextVersion }),
    });
  }

  async accept(propertyId: string, recommendationId: string, request: RecommendationScheduleRequest): Promise<OwnerRecommendation> {
    const body = await apiFetch<unknown>(`/api/owner/properties/${encodeURIComponent(propertyId)}/recommendations/${encodeURIComponent(recommendationId)}/accept`, {
      method: 'POST',
      body: JSON.stringify(request),
    });
    return normalize(extractApiData<RawRecommendation>(body));
  }

  async dismiss(propertyId: string, recommendationId: string): Promise<OwnerRecommendation> {
    const body = await apiFetch<unknown>(`/api/owner/properties/${encodeURIComponent(propertyId)}/recommendations/${encodeURIComponent(recommendationId)}/dismiss`, { method: 'POST' });
    return normalize(extractApiData<RawRecommendation>(body));
  }
}
