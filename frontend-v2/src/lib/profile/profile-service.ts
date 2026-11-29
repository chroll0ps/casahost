import { apiFetch, extractApiData } from '@/lib/api/client';

export type OwnerProfile = {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  displayName?: string | null;
  email: string;
  phone?: string | null;
  address?: string | null;
  photoUrl?: string | null;
  role?: 'OWNER' | 'VIP_OWNER' | string | null;
  language?: string | null;
  theme?: string | null;
  notificationsEnabled?: boolean | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type OwnerProfileUpdate = {
  firstName?: string;
  lastName?: string;
  phone?: string;
  language?: string;
};

function unwrapProfile(body: unknown): OwnerProfile {
  const profile = extractApiData<Record<string, unknown>>(body);
  if (!profile || typeof profile !== 'object' || profile.id == null || typeof profile.email !== 'string') {
    throw new Error('Profile data is unavailable.');
  }
  return {
    ...profile,
    id: String(profile.id),
    email: profile.email,
  } as OwnerProfile;
}

export const ownerProfileService = {
  async getOwnerProfile(): Promise<OwnerProfile> {
    return unwrapProfile(await apiFetch<unknown>('/api/owner/profile'));
  },
  async updateOwnerProfile(update: OwnerProfileUpdate): Promise<OwnerProfile> {
    return unwrapProfile(await apiFetch<unknown>('/api/owner/profile', {
      method: 'PATCH',
      body: JSON.stringify(update),
    }));
  },
};
