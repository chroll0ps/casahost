import type {
  ActiveSessionRow,
  ActivationPinState,
  TrustedDeviceRow,
  UserDetailsRepository,
  UserDetailsSnapshot,
  WebLoginQrState,
} from '../repositories/interfaces';
import type { UserId } from '../types/domain';

export class UserDetailsService {
  constructor(private readonly repository: UserDetailsRepository) {}

  async getSnapshot(userId: string): Promise<UserDetailsSnapshot> {
    return this.repository.getSnapshot(userId as UserId);
  }

  async regenerateActivationPin(userId: string): Promise<ActivationPinState> {
    return this.repository.regenerateActivationPin(userId as UserId);
  }

  async invalidateActivationPin(userId: string): Promise<ActivationPinState> {
    return this.repository.invalidateActivationPin(userId as UserId);
  }

  async refreshWebLoginQr(userId: string): Promise<WebLoginQrState> {
    return this.repository.refreshWebLoginQr(userId as UserId);
  }

  async revokeTrustedDevice(userId: string, deviceId: string): Promise<readonly TrustedDeviceRow[]> {
    return this.repository.revokeTrustedDevice(userId as UserId, deviceId);
  }

  async signOutAllOtherSessions(userId: string): Promise<readonly ActiveSessionRow[]> {
    return this.repository.signOutAllOtherSessions(userId as UserId);
  }
}
