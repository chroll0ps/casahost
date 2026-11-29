/**
 * CASAHOST Owner Mobile — Authentication API Service
 * 
 * Direct typed client for Spring Boot authentication endpoints.
 * Operates on frozen backend contracts.
 */

import { apiClient, ApiRequestConfig } from '../api/client';
import {
  ActivationVerifyRequest,
  AuthTokensDto,
  OwnerActivationResponse,
  OwnerChallengeApproveRequest,
  OwnerChallengePreviewResponse,
  TrustedDeviceDto,
  OwnerChallengeScanRequest,
  OwnerChallengeStatusResponse,
  OwnerChallengeInitResponse,
  TemporaryCodeResponse,
  TemporaryCodeStatusResponse,
  RefreshTokenResponse,
  UserProfile,
} from './types';

export class AuthService {
  async getWebLoginCapabilities(): Promise<{ temporaryCodeEnabled: boolean }> {
    return await apiClient.get<{ temporaryCodeEnabled: boolean }>('/api/auth/owner/web-login/capabilities');
  }

  async bindTemporaryCodeChallenge(challengeId: string, trustedDeviceId: number): Promise<{ message: string }> {
    return await apiClient.post<{ message: string }>(
      `/api/auth/owner/challenges/${encodeURIComponent(challengeId)}/temporary-code/bind`,
      { trustedDeviceId },
    );
  }

  async generateTemporaryCode(challengeId: string, validitySeconds: number): Promise<TemporaryCodeResponse> {
    return await apiClient.post<TemporaryCodeResponse>(
      `/api/auth/owner/challenges/${encodeURIComponent(challengeId)}/temporary-code`,
      { validitySeconds },
    );
  }

  async getTemporaryCodeStatus(challengeId: string): Promise<TemporaryCodeStatusResponse> {
    return await apiClient.get<TemporaryCodeStatusResponse>(
      `/api/auth/owner/challenges/${encodeURIComponent(challengeId)}/temporary-code`,
    );
  }

  async initTemporaryCodeChallenge(): Promise<OwnerChallengeInitResponse> {
    return await apiClient.post<OwnerChallengeInitResponse>('/api/auth/owner/challenges', { mode: 'TEMPORARY_CODE' });
  }
  /** Stores the authenticated Owner's personal six-digit mobile PIN. */
  async setMobileLoginPin(pin: string): Promise<void> {
    await apiClient.post<{ message: string }>('/api/auth/owner/mobile-pin', { pin });
  }

  /**
   * Signs an already activated mobile installation back in.  The stable
   * installation fingerprint identifies the enrolled trusted device; the
   * personal PIN is a separate credential from activation and Web Login PINs.
   */
  async loginWithPersonalPin(
    email: string,
    pin: string,
    credentialFingerprint: string
  ): Promise<AuthTokensDto> {
    return await apiClient.post<AuthTokensDto>('/api/auth/owner/login', {
      email,
      pin,
      credentialFingerprint,
    });
  }

  /**
   * Verifies 6-digit one-time activation PIN and enrolls trusted device.
   * Emits critical zero-retry request.
   */
  async verifyActivation(request: ActivationVerifyRequest): Promise<OwnerActivationResponse> {
    return await apiClient.post<OwnerActivationResponse>(
      '/api/auth/owner/activation/verify',
      request
    );
  }

  async registerApprovalKey(
    trustedDeviceId: number,
    approvalPublicKey: string,
    approvalKeyAlgorithm: string
  ): Promise<TrustedDeviceDto> {
    return await apiClient.put<TrustedDeviceDto>(
      `/api/auth/owner/trusted-devices/${encodeURIComponent(trustedDeviceId)}/approval-key`,
      { approvalPublicKey, approvalKeyAlgorithm }
    );
  }

  async listTrustedDevices(): Promise<TrustedDeviceDto[]> {
    return await apiClient.get<TrustedDeviceDto[]>('/api/auth/owner/trusted-devices');
  }

  /**
   * Refreshes access token using device-bound refresh token.
   * Backend rotates the opaque refresh token and invalidates replayed tokens.
   */
  async refreshTokens(refreshToken: string): Promise<AuthTokensDto> {
    const response = await apiClient.post<RefreshTokenResponse>(
      '/api/auth/refresh-token',
      { refreshToken }
    );
    return response.data;
  }

  /** Revokes the canonical server session before local credentials are cleared. */
  async logout(): Promise<void> {
    await apiClient.post<{ message: string }>('/api/auth/logout', {});
  }

  /**
   * Validates active session identity against canonical authenticated principal endpoint.
   * Endpoint: GET /api/auth/me (accepts OWNER / VIP_OWNER).
   */
  async validateCurrentPrincipal(options?: Pick<ApiRequestConfig, 'skipSessionExpiredHandler'>): Promise<UserProfile> {
    const response = options
      ? await apiClient.get<Record<string, unknown>>('/api/auth/me', options)
      : await apiClient.get<Record<string, unknown>>('/api/auth/me');
    return {
      id: ((response.id ?? response.userId) as number) || 0,
      email: (response.email as string) || '',
      firstName: (response.firstName as string) || '',
      lastName: (response.lastName as string) || '',
      role: (response.role as string) || 'OWNER',
    };
  }

  /**
   * Binds scanned QR challenge to the authenticated Owner and exact trusted device.
   */
  async markChallengeScanned(
    challengeId: string,
    trustedDeviceId: number
  ): Promise<{ message: string }> {
    const payload: OwnerChallengeScanRequest = { trustedDeviceId };
    return await apiClient.post<{ message: string }>(
      `/api/auth/owner/challenges/${encodeURIComponent(challengeId)}/scanned`,
      payload
    );
  }

  /** Approval is fail-closed until a real server-verified proof is available. */
  async approveChallenge(
    challengeId: string,
    trustedDeviceId: number,
    approvalPayload?: string,
    signature?: string
  ): Promise<{ message: string }> {
    // Older callers may still reach this method, but the backend will reject
    // any request that does not contain the server-issued payload and native
    // signature. No legacy value is treated as approval proof.
    const payload = approvalPayload && signature
      ? ({ trustedDeviceId, approvalPayload, signature } satisfies OwnerChallengeApproveRequest)
      : { trustedDeviceId };
    return await apiClient.post<{ message: string }>(
      `/api/auth/owner/challenges/${encodeURIComponent(challengeId)}/approve`,
      payload
    );
  }

  async getChallengePreview(challengeId: string): Promise<OwnerChallengePreviewResponse> {
    return await apiClient.get<OwnerChallengePreviewResponse>(
      `/api/auth/owner/challenges/${encodeURIComponent(challengeId)}/preview`
    );
  }

  /**
   * Rejects Web Login QR challenge immediately, emitting REJECTED state to browser SSE.
   */
  async rejectChallenge(
    challengeId: string
  ): Promise<{ challengeId: string; status: string; message: string }> {
    return await apiClient.post<{ challengeId: string; status: string; message: string }>(
      `/api/auth/owner/challenges/${encodeURIComponent(challengeId)}/reject`,
      {}
    );
  }

  /**
   * Checks current status of a QR challenge.
   */
  async getChallengeStatus(challengeId: string): Promise<OwnerChallengeStatusResponse> {
    return await apiClient.get<OwnerChallengeStatusResponse>(
      `/api/auth/owner/challenges/${encodeURIComponent(challengeId)}/status`
    );
  }
}

export const authService = new AuthService();
