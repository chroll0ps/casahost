import { useAuthStore } from "@/lib/stores/useAuthStore";
import { 
  canViewProperty,
  canViewEnergy,
  canViewActivity,
  canViewStay,
  canViewRoom,
  canViewDevice,
  canControlDevice,
  canExecuteDeviceCommand,
  canManageScene,
  canManageAutomation,
  canManageGuestAccess,
  canManageTrustedDevice,
  canRevokeWebSession
} from "@/lib/auth/authorization";
import { Device, House, Room } from "@/types/domain";
import { DeviceCommand } from "@/types/permissions";

/**
 * A hook that exposes convenient permission check functions bound to the current auth context.
 * UI components should use this to conditionally render capabilities.
 */
export function usePermissions() {
  const context = useAuthStore((state) => state.context);

  return {
    context,
    canViewProperty: (property: House) => canViewProperty(context, property),
    canViewEnergy: (propertyId: string) => canViewEnergy(context, propertyId),
    canViewActivity: (propertyId: string) => canViewActivity(context, propertyId),
    canViewStay: (stayId: string) => canViewStay(context, stayId),
    canViewRoom: (room: Room) => canViewRoom(context, room),
    canViewDevice: (device: Device) => canViewDevice(context, device),
    canControlDevice: (device: Device) => canControlDevice(context, device),
    canExecuteDeviceCommand: (device: Device, command: DeviceCommand) => canExecuteDeviceCommand(context, device, command),
    canManageScene: (sceneId: string) => canManageScene(context, sceneId),
    canManageAutomation: (automationId: string) => canManageAutomation(context, automationId),
    canManageGuestAccess: (propertyId: string) => canManageGuestAccess(context, propertyId),
    canManageTrustedDevice: (deviceId: string) => canManageTrustedDevice(context, deviceId),
    canRevokeWebSession: (sessionId: string) => canRevokeWebSession(context, sessionId),
  };
}
