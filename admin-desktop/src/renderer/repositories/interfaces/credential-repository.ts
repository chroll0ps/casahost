import type {
  ActivationCode,
  TrustedDevice,
  TrustedDeviceId,
  UserId,
  WebSession,
  WebSessionId,
} from '../../types/domain';

export interface CredentialRepository {
  createActivationCode(userId: UserId): Promise<ActivationCode>;
  revokeActivationCode(userId: UserId): Promise<void>;
  listTrustedDevices(userId: UserId): Promise<readonly TrustedDevice[]>;
  revokeTrustedDevice(userId: UserId, trustedDeviceId: TrustedDeviceId): Promise<void>;
  listSessions(userId: UserId): Promise<readonly WebSession[]>;
  revokeSession(userId: UserId, sessionId: WebSessionId): Promise<void>;
}

