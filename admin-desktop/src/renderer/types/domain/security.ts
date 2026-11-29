import type {
  ActivationCodeId,
  EntityTimestamps,
  HouseId,
  IsoDateTime,
  TrustedDeviceId,
  UserId,
  WebLoginChallengeId,
  WebSessionId,
} from './shared';

export type ActivationCodeStatus = 'ACTIVE' | 'CONSUMED' | 'EXPIRED' | 'REVOKED' | 'LOCKED';

export type ActivationCode = EntityTimestamps & {
  readonly id: ActivationCodeId;
  readonly userId: UserId;
  readonly status: ActivationCodeStatus;
  readonly expiresAt: IsoDateTime;
  readonly remainingAttempts: number;
  readonly consumedAt?: IsoDateTime;
  readonly revokedAt?: IsoDateTime;
};

export type TrustedDeviceStatus = 'TRUSTED' | 'REVOKED';
export type TrustedDevicePlatform = 'IOS' | 'ANDROID' | 'WINDOWS' | 'MACOS' | 'LINUX' | 'OTHER';

export type TrustedDevice = EntityTimestamps & {
  readonly id: TrustedDeviceId;
  readonly userId: UserId;
  readonly displayName: string;
  readonly platform: TrustedDevicePlatform;
  readonly status: TrustedDeviceStatus;
  readonly trustedAt: IsoDateTime;
  readonly lastActiveAt?: IsoDateTime;
  readonly revokedAt?: IsoDateTime;
};

export type WebSessionStatus = 'ACTIVE' | 'EXPIRED' | 'REVOKED';

export type WebSession = EntityTimestamps & {
  readonly id: WebSessionId;
  readonly userId: UserId;
  readonly houseId?: HouseId;
  readonly status: WebSessionStatus;
  readonly startedAt: IsoDateTime;
  readonly expiresAt: IsoDateTime;
  readonly lastActiveAt?: IsoDateTime;
  readonly ipAddress?: string;
};

export const WEB_LOGIN_CHALLENGE_STATUSES = [
  'PENDING',
  'SCANNED',
  'APPROVED',
  'REJECTED',
  'EXPIRED',
  'CONSUMED',
] as const;

export type WebLoginChallengeStatus = (typeof WEB_LOGIN_CHALLENGE_STATUSES)[number];

export type WebLoginChallenge = EntityTimestamps & {
  readonly id: WebLoginChallengeId;
  readonly opaqueChallenge: string;
  readonly status: WebLoginChallengeStatus;
  readonly expiresAt: IsoDateTime;
  readonly userId?: UserId;
  readonly scannedAt?: IsoDateTime;
  readonly resolvedAt?: IsoDateTime;
};

