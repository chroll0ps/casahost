// @vitest-environment node

import { describe, expect, it } from 'vitest';

import {
  DEVICE_CAPABILITY_PROFILES,
  DEVICE_COMMAND_CODES,
  DEVICE_COMMAND_POLICIES,
  isSensitiveCommand,
  profileSupportsCommand,
  validateRoomDeviceAssignment,
  type DeviceInstanceId,
  type HouseId,
  type IsoDateTime,
  type PropertyDeviceAssignment,
  type PropertyDeviceAssignmentId,
  type Room,
  type RoomDeviceAssignment,
  type RoomDeviceAssignmentId,
  type RoomId,
} from '.';

const asIsoDateTime = (value: string) => value as IsoDateTime;
const timestamps = {
  createdAt: asIsoDateTime('2026-08-12T12:00:00Z'),
  updatedAt: asIsoDateTime('2026-08-12T12:00:00Z'),
};

describe('device capability architecture', () => {
  it('classifies every supported command with a security policy', () => {
    expect(Object.keys(DEVICE_COMMAND_POLICIES).sort()).toEqual(
      [...DEVICE_COMMAND_CODES].sort(),
    );
  });

  it('keeps sensors read-only and prevents invalid control commands', () => {
    expect(DEVICE_CAPABILITY_PROFILES.SENSOR).toEqual(['READ_STATE', 'READ_EVENTS']);
    expect(profileSupportsCommand('SENSOR', 'READ_STATE')).toBe(true);
    expect(profileSupportsCommand('SENSOR', 'TURN_ON')).toBe(false);
    expect(profileSupportsCommand('SENSOR', 'UNLOCK')).toBe(false);
  });

  it('marks security and administrative operations as sensitive and auditable', () => {
    for (const command of [
      'UNLOCK',
      'DISARM',
      'CONFIGURE_SECURITY',
      'CONFIGURE_CAMERA',
      'MANAGE_USERS',
      'PAIR_DEVICE',
      'RESTART_GATEWAY',
    ] as const) {
      expect(isSensitiveCommand(command)).toBe(true);
      expect(DEVICE_COMMAND_POLICIES[command].requiresConfirmation).toBe(true);
      expect(DEVICE_COMMAND_POLICIES[command].requiresAudit).toBe(true);
    }
  });
});

describe('device allocation invariants', () => {
  const houseId = 'house-oceanic' as HouseId;
  const roomId = 'room-master-suite' as RoomId;
  const deviceInstanceId = 'device-ac-ms-001' as DeviceInstanceId;
  const propertyAssignment: PropertyDeviceAssignment = {
    ...timestamps,
    id: 'property-assignment-1' as PropertyDeviceAssignmentId,
    houseId,
    deviceInstanceId,
    assignedAt: timestamps.createdAt,
  };
  const roomAssignment: RoomDeviceAssignment = {
    ...timestamps,
    id: 'room-assignment-1' as RoomDeviceAssignmentId,
    houseId,
    roomId,
    deviceInstanceId,
    assignedAt: timestamps.createdAt,
  };
  const room: Room = {
    ...timestamps,
    id: roomId,
    houseId,
    name: 'Master Suite',
    type: 'MASTER_SUITE',
    status: 'ACTIVE',
  };

  it('accepts a room assignment only inside the active property allocation', () => {
    expect(validateRoomDeviceAssignment(propertyAssignment, roomAssignment, room)).toEqual({
      valid: true,
    });
  });

  it('rejects cross-property room allocation', () => {
    expect(
      validateRoomDeviceAssignment(
        propertyAssignment,
        { ...roomAssignment, houseId: 'house-other' as HouseId },
        room,
      ),
    ).toEqual({ valid: false, reason: 'Device and room must belong to the same property.' });
  });
});
