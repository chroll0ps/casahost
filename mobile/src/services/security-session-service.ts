import { apiClient } from '../api/client';
import { OwnerSecuritySession } from '../types/security-session';

export class SecuritySessionService {
  async listSessions(): Promise<OwnerSecuritySession[]> {
    return apiClient.get<OwnerSecuritySession[]>('/api/owner/security/sessions');
  }

  async getSession(id: number): Promise<OwnerSecuritySession> {
    return apiClient.get<OwnerSecuritySession>(`/api/owner/security/sessions/${encodeURIComponent(id)}`);
  }

  async revokeSession(id: number): Promise<void> {
    await apiClient.delete(`/api/owner/security/sessions/${encodeURIComponent(id)}`);
  }

  async revokeOtherSessions(): Promise<{ revokedCount?: number }> {
    return apiClient.post<{ revokedCount?: number }>('/api/owner/security/sessions/revoke-others', {});
  }
}

export const securitySessionService = new SecuritySessionService();
