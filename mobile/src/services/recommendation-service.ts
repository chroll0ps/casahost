import { apiClient } from '../api/client';
import { OwnerRecommendation, RecommendationScheduleRequest } from '../types/recommendation';

export class RecommendationService {
  list(propertyId: number): Promise<OwnerRecommendation[]> {
    return apiClient.get(`/api/owner/properties/${propertyId}/recommendations`);
  }

  async presented(propertyId: number, recommendationId: number): Promise<void> {
    await apiClient.post(`/api/owner/properties/${propertyId}/recommendations/${recommendationId}/presented`, {
      presentationContextVersion: 'owner-mobile-r14-v1',
    });
  }

  accept(propertyId: number, recommendationId: number, request: RecommendationScheduleRequest): Promise<OwnerRecommendation> {
    return apiClient.post(`/api/owner/properties/${propertyId}/recommendations/${recommendationId}/accept`, request);
  }

  dismiss(propertyId: number, recommendationId: number): Promise<OwnerRecommendation> {
    return apiClient.post(`/api/owner/properties/${propertyId}/recommendations/${recommendationId}/dismiss`);
  }
}

export const recommendationService = new RecommendationService();
