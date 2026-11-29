import type { DeviceCommandCode } from './devices';
import type {
  AdminUserId,
  DeviceCapabilityId,
  DeviceInstanceId,
  EntityTimestamps,
  HouseId,
  RoomId,
  UserDeviceCapabilityPermissionId,
  UserDevicePermissionId,
  UserId,
} from './shared';

export type PermissionDecision = 'ALLOW' | 'DENY' | 'INHERIT';
export type EffectivePermissionDecision = Exclude<PermissionDecision, 'INHERIT'>;

export type PermissionSource =
  | 'ROLE_BASELINE'
  | 'PROPERTY_MEMBERSHIP'
  | 'PLAN_POLICY'
  | 'PROPERTY_POLICY'
  | 'ROOM_POLICY'
  | 'DEVICE_POLICY'
  | 'CAPABILITY_POLICY'
  | 'TEMPORARY_POLICY'
  | 'DEVICE_CAPABILITY'
  | 'SYSTEM_SAFETY';

export type PermissionScope =
  | { readonly kind: 'PROPERTY'; readonly houseId: HouseId }
  | { readonly kind: 'ROOM'; readonly houseId: HouseId; readonly roomId: RoomId }
  | {
      readonly kind: 'DEVICE';
      readonly houseId: HouseId;
      readonly deviceInstanceId: DeviceInstanceId;
    }
  | {
      readonly kind: 'CAPABILITY';
      readonly houseId: HouseId;
      readonly deviceInstanceId: DeviceInstanceId;
      readonly capabilityId: DeviceCapabilityId;
      readonly command: DeviceCommandCode;
    };

export type PermissionAuditMetadata = {
  readonly changedByAdminUserId: AdminUserId;
  readonly reason?: string;
};

export type UserDevicePermission = EntityTimestamps &
  PermissionAuditMetadata & {
    readonly id: UserDevicePermissionId;
    readonly userId: UserId;
    readonly scope: Exclude<PermissionScope, { readonly kind: 'CAPABILITY' }>;
    readonly decision: PermissionDecision;
  };

export type UserDeviceCapabilityPermission = EntityTimestamps &
  PermissionAuditMetadata & {
    readonly id: UserDeviceCapabilityPermissionId;
    readonly userId: UserId;
    readonly scope: Extract<PermissionScope, { readonly kind: 'CAPABILITY' }>;
    readonly decision: PermissionDecision;
  };

export type PermissionResolutionReasonCode =
  | 'VALID_AUTHORIZATION'
  | 'CROSS_TENANT'
  | 'NO_PROPERTY_MEMBERSHIP'
  | 'ROOM_OUT_OF_SCOPE'
  | 'DEVICE_NOT_INSTALLED'
  | 'DEVICE_HIDDEN'
  | 'VIEW_ONLY'
  | 'UNSUPPORTED_CAPABILITY'
  | 'EXPLICIT_DENY'
  | 'TEMPORARY_RESTRICTION'
  | 'ADMINISTRATIVE_RESTRICTION'
  | 'PLAN_RESTRICTION'
  | 'BASELINE_FALLBACK'
  | 'BASELINE_DENY';

export type DiagnosticStepTrace = {
  readonly stepName: string;
  readonly passed: boolean;
  readonly description: string;
  readonly code: PermissionResolutionReasonCode | 'PASSED';
};

export type EffectivePermissionExplanation = {
  readonly decision: EffectivePermissionDecision;
  readonly source: PermissionSource;
  readonly scope: PermissionScope;
  readonly reason: string;
  readonly reasonCode: PermissionResolutionReasonCode;
  readonly evaluatedRuleIds: readonly string[];
  readonly canView: boolean;
  readonly canControl: boolean;
  readonly diagnosticTrace?: readonly DiagnosticStepTrace[];
};

export type DeviceCommandEvaluation = {
  readonly command: DeviceCommandCode;
  readonly label: string;
  readonly risk: 'READ_ONLY' | 'STANDARD' | 'SENSITIVE' | 'ADMINISTRATIVE';
  readonly decision: EffectivePermissionDecision;
  readonly source: PermissionSource;
  readonly reasonCode: PermissionResolutionReasonCode;
  readonly reason: string;
};

export type DeviceEvaluationSummary = {
  readonly instanceId: DeviceInstanceId;
  readonly displayName: string;
  readonly modelName: string;
  readonly category: string;
  readonly roomId: RoomId;
  readonly roomName: string;
  readonly canView: boolean;
  readonly canControl: boolean;
  readonly allowedCommands: readonly DeviceCommandCode[];
  readonly deniedCommands: readonly DeviceCommandCode[];
  readonly commandEvaluations: readonly DeviceCommandEvaluation[];
};

export type PropertyEvaluationSummary = {
  readonly houseId: HouseId;
  readonly houseName: string;
  readonly userIsPropertyMember: boolean;
  readonly visibleDevicesCount: number;
  readonly controllableDevicesCount: number;
  readonly activeDevicesCount: number;
  readonly devices: readonly DeviceEvaluationSummary[];
};

