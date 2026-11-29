import type {
  HouseId,
  UserDeviceCapabilityPermission,
  UserDevicePermission,
  UserId,
} from '../../types/domain';

export type UserDevicePolicy = {
  readonly userId: UserId;
  readonly houseId: HouseId;
  readonly devicePermissions: readonly UserDevicePermission[];
  readonly capabilityPermissions: readonly UserDeviceCapabilityPermission[];
};

export type ReplaceUserDevicePolicyInput = Omit<UserDevicePolicy, 'userId' | 'houseId'>;

export interface DevicePermissionRepository {
  getPolicy(userId: UserId, houseId: HouseId): Promise<UserDevicePolicy>;
  replacePolicy(
    userId: UserId,
    houseId: HouseId,
    policy: ReplaceUserDevicePolicyInput,
  ): Promise<UserDevicePolicy>;
}

