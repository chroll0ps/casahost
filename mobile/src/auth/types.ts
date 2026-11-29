/**
 * CASAHOST Owner Mobile — Authentication & Session Types
 * 
 * Strict typed domain models reflecting the frozen PRE-M2 backend contracts.
 */

export type SessionState =
  | 'BOOTSTRAPPING'
  | 'NO_SESSION'
  | 'LOGIN_REQUIRED'
  | 'ACTIVATING'
  | 'PIN_SETUP_REQUIRED'
  | 'ACTIVATED'
  | 'LOCKED'
  | 'UNLOCKING'
  | 'UNLOCKED'
  | 'REFRESHING'
  | 'SESSION_EXPIRED'
  | 'LOGGING_OUT'
  | 'ERROR';

/** Background status of the stored server session while the local gate is visible. */
export type ServerSessionValidationState = 'IDLE' | 'CHECKING' | 'VALID' | 'INVALID' | 'UNAVAILABLE';

export type DeviceType = 'PHONE' | 'TABLET' | 'DESKTOP' | 'OTHER';

export interface UserProfile {
  id: number;
  firstName?: string;
  lastName?: string;
  email: string;
  phone?: string;
  photoUrl?: string;
  role: string;
  language?: string;
  theme?: string;
  notificationsEnabled?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface TrustedDeviceDto {
  id: number;
  userId: number;
  deviceName: string;
  deviceType: DeviceType;
  status: 'ACTIVE' | 'REVOKED';
  enrolledAt?: string;
  lastActiveAt?: string;
  approvalKeyId?: string;
  approvalKeyAlgorithm?: string;
  approvalKeyRegisteredAt?: string;
}

export interface AuthTokensDto {
  token: string;
  refreshToken: string;
  user: UserProfile;
  trustedDeviceId?: number;
}

export interface ActivationVerifyRequest {
  userId: number;
  pin: string;
  deviceName: string;
  deviceType: DeviceType;
  credentialFingerprint: string;
  approvalPublicKey?: string;
  approvalKeyAlgorithm?: string;
}

export interface OwnerActivationResponse {
  trustedDevice: TrustedDeviceDto;
  auth: AuthTokensDto;
}

export interface RefreshTokenRequest {
  refreshToken: string;
}

export interface RefreshTokenResponse {
  success: boolean;
  message?: string;
  data: AuthTokensDto;
}

export interface OwnerChallengeScanRequest {
  trustedDeviceId: number;
}

export interface OwnerChallengeApproveRequest {
  trustedDeviceId: number;
  approvalPayload: string;
  signature: string;
}

export interface OwnerChallengePreviewResponse {
  challengeId: string;
  status: ChallengeStatusType;
  createdAt?: string;
  expiresAt: string;
  trustedDeviceId: number;
  trustedDeviceName?: string;
  approvalKeyId: string;
  approvalPayload: string;
}

export type ChallengeStatusType =
  | 'PENDING'
  | 'SCANNED'
  | 'APPROVED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'CONSUMED';

export interface OwnerChallengeStatusResponse {
  challengeId: string;
  status: ChallengeStatusType;
}

export interface OwnerChallengeInitResponse {
  challengeId: string;
  qrPayload: string;
  browserToken: string;
  expiresAt: string;
}

export interface TemporaryCodeResponse {
  challengeId: string;
  code: string;
  expiresAt: string;
  validitySeconds: number;
  status: 'ACTIVE';
}

export interface TemporaryCodeStatusResponse {
  challengeId: string;
  status: 'NONE' | 'ACTIVE' | 'EXPIRED' | 'CONSUMED' | 'EXHAUSTED';
  expiresAt?: string;
  validitySeconds?: number;
}

export interface QrParseResult {
  valid: boolean;
  challengeId?: string;
  /** Canonical purpose encoded by the server-issued QR payload. */
  kind?: 'SECURE_QR' | 'TEMPORARY_CODE_PAIRING';
  error?: string;
}
