export type PermissionEffect = "ALLOW" | "DENY" | "INHERIT";

export type ResourceScope =
  | "TENANT"
  | "PROPERTY"
  | "ROOM"
  | "DEVICE"
  | "COMMAND"
  | "FEATURE";

export type OwnerMembershipType =
  | "TENANT_OWNER"
  | "PROPERTY_MANAGER"
  | "AUTHORIZED_MEMBER";

export interface TenantMembership {
  tenantId: string;
  membershipType: OwnerMembershipType;
  propertyIds: string[];
}

export interface EffectivePermission {
  scope: ResourceScope;
  resourceId?: string; // If undefined, applies to all resources in scope
  capability: string; // e.g., 'canViewProperty', 'canControlDevice'
  effect: PermissionEffect;
}

export interface OwnerAuthorizationContext {
  userId: string;
  tenantId: string;
  memberships: TenantMembership[];
  activePropertyId?: string;
  permissions: EffectivePermission[];
}

// Common device capabilities mapped to action permissions
export type DeviceCommand =
  | "TURN_ON"
  | "TURN_OFF"
  | "SET_TEMPERATURE"
  | "SET_MODE"
  | "SET_FAN_SPEED"
  | "SET_SWING"
  | "SET_ECO_MODE"
  | "SET_BRIGHTNESS"
  | "SET_POSITION"
  | "SET_COLOR"
  | "UNLOCK"
  | "LOCK"
  | "OPEN"
  | "CLOSE"
  | "STOP"
  | "ARM_AWAY"
  | "ARM_HOME"
  | "DISARM";
