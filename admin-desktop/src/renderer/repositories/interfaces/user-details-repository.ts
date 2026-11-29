import type {
  AccountStatus,
  IsoDateTime,
  UserId,
  UserRole,
} from '../../types/domain';

export type UserDetailsPlatform = 'MOBILE' | 'DESKTOP' | 'TABLET' | 'WEB';

export type UserDetailsProfile = {
  readonly id: UserId;
  readonly displayName: string;
  readonly email: string;
  readonly phone?: string | undefined;
  readonly role: UserRole;
  readonly roleLabel: string;
  readonly isPrimaryOwner: boolean;
  readonly status: AccountStatus;
  readonly statusLabel: string;
  readonly statusDescription: string;
  readonly avatarPosition?: number | undefined;
  readonly memberSinceDate: string;
  readonly memberSinceAgo: string;
  readonly assignedProperty: {
    readonly id: string;
    readonly name: string;
    readonly city: string;
    readonly country: string;
  };
  readonly clientAccountName?: string | undefined;
};

export type ActivationPinStatus = 'NONE' | 'ACTIVE' | 'EXPIRED' | 'CONSUMED' | 'REVOKED';

export type ActivationPinState = {
  readonly pin: string;
  readonly expiresAt: IsoDateTime;
  readonly remainingSeconds: number;
  readonly status: ActivationPinStatus;
};

export type WebLoginQrStatus = 'PENDING' | 'SCANNED' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'CONSUMED';

export type WebLoginQrState = {
  readonly challengeId: string;
  readonly qrPayload: string;
  readonly expiresAt: IsoDateTime;
  readonly remainingSeconds: number;
  readonly status: WebLoginQrStatus;
};

export type TrustedDeviceRow = {
  readonly id: string;
  readonly displayName: string;
  readonly platform: 'IOS' | 'ANDROID' | 'MACOS' | 'WINDOWS' | 'LINUX' | 'WEB';
  readonly typeLabel: 'Mobile' | 'Desktop' | 'Tablet';
  readonly lastSeenAgo: string;
  readonly status: 'TRUSTED' | 'REVOKED';
  readonly ipAddress?: string | undefined;
};

export type ActiveSessionRow = {
  readonly id: string;
  readonly sessionName: string;
  readonly platform: UserDetailsPlatform;
  readonly location: string;
  readonly ipAddress: string;
  readonly startedAgo: string;
  readonly isCurrent: boolean;
};

export type SecurityAuditLogOutcome = 'SUCCESS' | 'FAILURE' | 'WARNING';

export type SecurityAuditLogRow = {
  readonly id: string;
  readonly eventType: string;
  readonly eventLabel: string;
  readonly details: string;
  readonly timeAgo: string;
  readonly outcome: SecurityAuditLogOutcome;
};

export type UserDetailsSnapshot = {
  readonly user: UserDetailsProfile;
  readonly activationPin: ActivationPinState;
  readonly webLoginQr: WebLoginQrState;
  readonly trustedDevices: readonly TrustedDeviceRow[];
  readonly activeSessions: readonly ActiveSessionRow[];
  readonly auditLogs: readonly SecurityAuditLogRow[];
};

export interface UserDetailsRepository {
  getSnapshot(userId: UserId): Promise<UserDetailsSnapshot>;
  regenerateActivationPin(userId: UserId): Promise<ActivationPinState>;
  invalidateActivationPin(userId: UserId): Promise<ActivationPinState>;
  refreshWebLoginQr(userId: UserId): Promise<WebLoginQrState>;
  revokeTrustedDevice(userId: UserId, deviceId: string): Promise<readonly TrustedDeviceRow[]>;
  signOutAllOtherSessions(userId: UserId): Promise<readonly ActiveSessionRow[]>;
}
