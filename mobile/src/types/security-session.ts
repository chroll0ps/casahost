/** Safe projection of the canonical owner security-session response. */
export type OwnerSessionStatus = 'ACTIVE' | 'EXPIRED' | 'REVOKED' | string;

export interface OwnerSecuritySession {
  id: number;
  clientType?: string | null;
  platform?: string | null;
  status?: OwnerSessionStatus | null;
  trustedDeviceId?: number | null;
  createdAt?: string | null;
  lastSeenAt?: string | null;
  expiresAt?: string | null;
  revokedAt?: string | null;
  currentSession: boolean;
}
