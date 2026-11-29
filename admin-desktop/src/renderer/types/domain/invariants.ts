import type { PropertyDeviceAssignment, RoomDeviceAssignment } from './devices';
import type { Room } from './property';

export type DomainInvariantResult =
  | { readonly valid: true }
  | { readonly valid: false; readonly reason: string };

export function validateRoomDeviceAssignment(
  propertyAssignment: PropertyDeviceAssignment,
  roomAssignment: RoomDeviceAssignment,
  room: Room,
): DomainInvariantResult {
  if (propertyAssignment.deviceInstanceId !== roomAssignment.deviceInstanceId) {
    return { valid: false, reason: 'Room assignment targets a different device instance.' };
  }

  if (
    propertyAssignment.houseId !== roomAssignment.houseId ||
    roomAssignment.houseId !== room.houseId
  ) {
    return { valid: false, reason: 'Device and room must belong to the same property.' };
  }

  if (roomAssignment.roomId !== room.id) {
    return { valid: false, reason: 'Room assignment does not target the supplied room.' };
  }

  if (propertyAssignment.unassignedAt || roomAssignment.unassignedAt) {
    return { valid: false, reason: 'Inactive assignments cannot be used as current allocation.' };
  }

  return { valid: true };
}

