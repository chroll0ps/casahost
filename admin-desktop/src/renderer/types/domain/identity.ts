import type {
  AdminUserId,
  EntityTimestamps,
  HouseId,
  HouseMemberId,
  IsoDateTime,
  UserId,
} from './shared';

export const ADMIN_ROLES = [
  'SUPER_ADMIN',
  'OPERATIONS_ADMIN',
  'DEPLOYMENT_ADMIN',
  'TECHNICAL_ADMIN',
  'MAINTENANCE_OPERATOR',
] as const;

export type AdminRole = (typeof ADMIN_ROLES)[number];

export const USER_ROLES = [
  'VIP_OWNER',
  'ESTATE_DIRECTOR',
  'HOST_MANAGER',
  'TECHNICIAN',
  'GUEST',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export type AccountStatus = 'ACTIVE' | 'PENDING' | 'SUSPENDED' | 'REVOKED';

export type AdminUser = EntityTimestamps & {
  readonly id: AdminUserId;
  readonly displayName: string;
  readonly email: string;
  readonly role: AdminRole;
  readonly status: AccountStatus;
  readonly lastActiveAt?: IsoDateTime;
};

export type User = EntityTimestamps & {
  readonly id: UserId;
  readonly displayName: string;
  readonly email: string;
  readonly phone?: string;
  readonly avatarAssetId?: string;
  readonly status: AccountStatus;
  readonly lastActiveAt?: IsoDateTime;
};

export type HouseMembershipStatus = 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'EXPIRED';

export type HouseMember = EntityTimestamps & {
  readonly id: HouseMemberId;
  readonly houseId: HouseId;
  readonly userId: UserId;
  readonly role: UserRole;
  readonly status: HouseMembershipStatus;
  readonly validFrom: IsoDateTime;
  readonly validUntil?: IsoDateTime;
};

