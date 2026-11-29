import { apiClient } from '../api/client';
import { OwnerProfile, OwnerProfileUpdate } from './types';

/** Typed access to the canonical principal-scoped Owner profile API. */
export class OwnerProfileService {
  async getOwnerProfile(): Promise<OwnerProfile> {
    return apiClient.get<OwnerProfile>('/api/owner/profile');
  }

  async updateOwnerProfile(update: OwnerProfileUpdate): Promise<OwnerProfile> {
    return apiClient.patch<OwnerProfile>('/api/owner/profile', update);
  }
}

export const ownerProfileService = new OwnerProfileService();
