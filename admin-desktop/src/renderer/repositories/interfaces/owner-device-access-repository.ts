import type { DeviceCategory, DeviceCommandCode, OwnerPolicyRule, PermissionDecision } from '../../types/domain';

export type OwnerAccessMembership = { readonly houseId: string; readonly houseName: string; readonly city: string; readonly role: 'OWNER' | 'CO_OWNER'; readonly active: boolean };
export type OwnerAccessRoom = { readonly id: string; readonly name: string; readonly floor: string };
export type OwnerAccessCommand = { readonly capabilityId: string; readonly code: DeviceCommandCode; readonly label: string; readonly risk: 'READ_ONLY' | 'STANDARD' | 'SENSITIVE' | 'ADMINISTRATIVE'; readonly systemLocked?: boolean; readonly systemReason?: string; readonly explicitDecision?: PermissionDecision; readonly effectiveDecision?: PermissionDecision };
export type OwnerAccessDevice = {
  readonly instanceId: string; readonly displayName: string; readonly modelName: string; readonly modelCode: string; readonly deviceType?: string; readonly category: DeviceCategory;
  readonly roomId: string; readonly roomName: string; readonly serialNumber: string; readonly runtimeStatus: string; readonly lastSeen: string;
  readonly commands: readonly OwnerAccessCommand[];
};
export type OwnerAccessAudit = { readonly id: string; readonly actorName: string; readonly targetUserName: string; readonly houseName: string; readonly target: string; readonly oldDecision: PermissionDecision; readonly newDecision: PermissionDecision; readonly timestamp: string; readonly reason?: string };
export type OwnerDeviceAccessSnapshot = {
  readonly user: { readonly id: string; readonly name: string; readonly email: string; readonly avatarAssetId?: string };
  readonly memberships: readonly OwnerAccessMembership[]; readonly property: OwnerAccessMembership; readonly rooms: readonly OwnerAccessRoom[]; readonly devices: readonly OwnerAccessDevice[];
  readonly rules: readonly OwnerPolicyRule[]; readonly revision: number; readonly storageSemantics?: 'GRANT_ONLY' | 'GRANT_AND_DENY'; readonly planDefault: 'ALLOW' | 'DENY'; readonly roleDefault: 'ALLOW' | 'DENY'; readonly audits: readonly OwnerAccessAudit[];
};
export type SaveOwnerDeviceAccessInput = { readonly expectedRevision: number; readonly rules: readonly OwnerPolicyRule[]; readonly reason?: string | undefined; readonly actorName: string };

export interface OwnerDeviceAccessRepository {
  /** Future REST: GET /api/admin/users/{userId}/device-access?houseId=. */
  getWorkspace(userId: string, houseId?: string): Promise<OwnerDeviceAccessSnapshot>;
  /** Future REST: PUT /api/admin/users/{userId}/device-access/{houseId} with optimistic revision. */
  savePolicy(userId: string, houseId: string, input: SaveOwnerDeviceAccessInput): Promise<OwnerDeviceAccessSnapshot>;
}
