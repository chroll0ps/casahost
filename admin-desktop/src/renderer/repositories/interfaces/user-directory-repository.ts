export type UserDirectoryRole =
  | 'VIP_OWNER'
  | 'ESTATE_DIRECTOR'
  | 'HOST_MANAGER'
  | 'TECHNICIAN'
  | 'GUEST';

export type UserDirectoryActivationStatus =
  | 'ACTIVATED'
  | 'PENDING'
  | 'REVOKED'
  | 'NOT_ACTIVATED'
  | 'EXPIRED';

export type UserDirectoryAccountStatus =
  | 'ACTIVE'
  | 'PENDING'
  | 'REVOKED'
  | 'SUSPENDED';

export type UserDirectoryMetricItem = {
  readonly count: number;
  readonly trendPercent: number;
};

export type UserDirectoryMetrics = {
  readonly totalUsers: UserDirectoryMetricItem;
  readonly vipOwners: UserDirectoryMetricItem;
  readonly activeSessions: UserDirectoryMetricItem;
  readonly temporaryGuestKeys: UserDirectoryMetricItem;
};

export type UserDirectoryAssignedProperty = {
  readonly id: string;
  readonly name: string;
  readonly city: string;
  readonly imageAssetId?: string | undefined;
  readonly imagePosition?: number | undefined;
};

export type UserDirectoryRow = {
  readonly id: string;
  readonly displayName: string;
  readonly email: string;
  readonly phone?: string | undefined;
  readonly avatarAssetId?: string | undefined;
  readonly avatarPosition?: number | undefined;
  readonly role: UserDirectoryRole;
  readonly assignedProperty?: UserDirectoryAssignedProperty | undefined;
  readonly mobileActivation: {
    readonly status: UserDirectoryActivationStatus;
    readonly date: string;
  };
  /** Represents effective authorized device access count (not raw installed hardware count) */
  readonly activeDevices: number;
  readonly lastActive: {
    readonly timestamp: string;
    readonly label: string;
    readonly state: 'ONLINE' | 'RECENT' | 'IDLE' | 'INACTIVE';
  };
  readonly status: UserDirectoryAccountStatus;
};

export type UserDirectoryRecentActivity = {
  readonly id: string;
  readonly userName: string;
  readonly userAvatarPosition?: number | undefined;
  readonly action: string;
  readonly timeAgo: string;
  readonly dotColor: 'GREEN' | 'ORANGE' | 'GRAY';
};

export type UserDirectoryEnrollment = {
  readonly id: string;
  readonly userName: string;
  readonly initials: string;
  readonly initialsColor: 'PURPLE' | 'GREEN' | 'ORANGE';
  readonly propertyName: string;
  readonly enrolledAgo: string;
};

export type UserDirectoryFilters = {
  readonly role?: ('ALL' | UserDirectoryRole) | undefined;
  readonly propertyId?: string | undefined;
  readonly activationStatus?: ('ALL' | UserDirectoryActivationStatus) | undefined;
  readonly accountStatus?: ('ALL' | UserDirectoryAccountStatus) | undefined;
  readonly search?: string | undefined;
  readonly page?: number | undefined;
  readonly pageSize?: number | undefined;
};

export type UserDirectoryPropertyOption = {
  readonly id: string;
  readonly name: string;
  readonly city: string;
};

export type UserDirectorySnapshot = {
  readonly metrics: UserDirectoryMetrics;
  readonly rows: readonly UserDirectoryRow[];
  readonly totalCount: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly properties: readonly UserDirectoryPropertyOption[];
  readonly recentActivity: readonly UserDirectoryRecentActivity[];
  readonly newEnrollments: readonly UserDirectoryEnrollment[];
  readonly updatedAt: string;
};

export type CreateDirectoryUserInput = {
  readonly displayName: string;
  readonly email: string;
  readonly phone?: string | undefined;
  readonly role: UserDirectoryRole;
  readonly propertyId?: string | undefined;
  readonly clientAccountMode?: 'NEW_CLIENT' | 'EXISTING_CLIENT' | undefined;
  readonly clientAccountName?: string | undefined;
  readonly targetTenantId?: string | undefined;
};

export type ClientAccountOption = {
  readonly id: string;
  readonly name: string;
  readonly code: string;
  readonly status: string;
  readonly ownerName: string;
  readonly propertyCount: number;
};

export interface UserDirectoryRepository {
  /** Future REST parity: GET /api/admin/users/directory */
  getSnapshot(filters?: UserDirectoryFilters): Promise<UserDirectorySnapshot>;
  listClientAccounts(): Promise<readonly ClientAccountOption[]>;
  /** Future REST parity: POST /api/admin/users */
  createUser(input: CreateDirectoryUserInput): Promise<UserDirectorySnapshot>;
  /** Future REST parity: PATCH /api/admin/users/{userId}/status */
  updateUserStatus(userId: string, status: UserDirectoryAccountStatus): Promise<UserDirectorySnapshot>;
  deleteUser(userId: string): Promise<UserDirectorySnapshot>;
}
