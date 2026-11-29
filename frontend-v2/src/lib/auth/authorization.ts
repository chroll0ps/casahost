import { OwnerAuthorizationContext, PermissionEffect, ResourceScope, DeviceCommand } from "@/types/permissions";
import { Device, House, Room, GuestAccessGrant } from "@/types/domain";

/**
 * Core Policy Evaluator
 * Checks whether a specific capability is granted on a given resource scope and optional resource ID.
 * Explicit DENY overrides any INHERIT or ALLOW.
 */
export function evaluateCapability(
  context: OwnerAuthorizationContext,
  capability: string,
  scope: ResourceScope,
  resourceId?: string
): boolean {
  let isAllowed = false;

  for (const perm of context.permissions) {
    if (perm.capability === capability && perm.scope === scope) {
      // If resourceId is undefined, it applies to all resources in that scope
      if (perm.resourceId === undefined || perm.resourceId === resourceId) {
        if (perm.effect === "DENY") {
          return false; // Explicit DENY overrides everything
        }
        if (perm.effect === "ALLOW") {
          isAllowed = true;
        }
      }
    }
  }

  return isAllowed;
}

// ------------------------------------------------------------------
// Property & Tenant Scoped Authorization
// ------------------------------------------------------------------

export function canViewProperty(context: OwnerAuthorizationContext, property: House): boolean {
  if (property.tenantId !== context.tenantId) return false;
  
  // Must have membership to the property
  const hasMembership = context.memberships.some(m => 
    m.tenantId === property.tenantId && m.propertyIds.includes(property.id)
  );
  if (!hasMembership) return false;

  return evaluateCapability(context, "canViewProperty", "PROPERTY", property.id);
}

export function canViewEnergy(context: OwnerAuthorizationContext, propertyId: string): boolean {
  return evaluateCapability(context, "canViewEnergy", "PROPERTY", propertyId);
}

export function canViewActivity(context: OwnerAuthorizationContext, propertyId: string): boolean {
  return evaluateCapability(context, "canViewActivity", "PROPERTY", propertyId);
}

export function canViewStay(context: OwnerAuthorizationContext, stayId: string): boolean {
  return evaluateCapability(context, "canViewStay", "PROPERTY", stayId);
}

// ------------------------------------------------------------------
// Room & Device Scoped Authorization
// ------------------------------------------------------------------

export function canViewRoom(context: OwnerAuthorizationContext, room: Room): boolean {
  return evaluateCapability(context, "canViewRoom", "ROOM", room.id);
}

export function canViewDevice(context: OwnerAuthorizationContext, device: Device): boolean {
  // If the device schema has explicit permission data embedded (from backend), it can override context
  if (device.permissions?.canView === false) {
    return false;
  }
  return evaluateCapability(context, "canViewDevice", "DEVICE", device.id);
}

export function canControlDevice(context: OwnerAuthorizationContext, device: Device): boolean {
  // Read-only sensors can never be controlled
  if (device.type === "sensor") return false;

  if (device.permissions?.canControl === false) {
    return false;
  }
  return evaluateCapability(context, "canControlDevice", "DEVICE", device.id);
}

export function canExecuteDeviceCommand(context: OwnerAuthorizationContext, device: Device, command: DeviceCommand): boolean {
  // If device cannot be controlled at all
  if (!canControlDevice(context, device)) return false;

  // Check if command is explicitly allowed on device schema
  if (device.permissions?.allowedCommands) {
    if (!device.permissions.allowedCommands.includes(command)) {
      return false;
    }
  }

  // Check against context policy
  return evaluateCapability(context, `canExecuteCommand:${command}`, "COMMAND", device.id);
}

// ------------------------------------------------------------------
// Automations & Scenes
// ------------------------------------------------------------------

export function canManageScene(context: OwnerAuthorizationContext, sceneId: string): boolean {
  return evaluateCapability(context, "canManageScene", "FEATURE", sceneId);
}

export function canManageAutomation(context: OwnerAuthorizationContext, automationId: string): boolean {
  return evaluateCapability(context, "canManageAutomation", "FEATURE", automationId);
}

// ------------------------------------------------------------------
// Guest Access & Security
// ------------------------------------------------------------------

export function canManageGuestAccess(context: OwnerAuthorizationContext, propertyId: string): boolean {
  return evaluateCapability(context, "canManageGuestAccess", "PROPERTY", propertyId);
}

export function canManageTrustedDevice(context: OwnerAuthorizationContext, trustedDeviceId: string): boolean {
  return evaluateCapability(context, "canManageTrustedDevice", "FEATURE", trustedDeviceId);
}

export function canRevokeWebSession(context: OwnerAuthorizationContext, sessionId: string): boolean {
  return evaluateCapability(context, "canRevokeWebSession", "FEATURE", sessionId);
}
