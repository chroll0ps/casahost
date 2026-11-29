// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { createMockDatabase } from './mock-database';
import { createMockRepositories } from './mock-repositories';
import { MockScenarioController } from './mock-scenario';

function subject() { return createMockRepositories(createMockDatabase(), new MockScenarioController()); }

describe('room configurator repository contract', () => {
  it('deep clones snapshots and persists validated configuration inputs', async () => {
    const repositories = subject(); const first = await repositories.roomConfigurator.getSnapshot('room-master-suite');
    const changed = { ...first.configuration, targetTemperature: 24, notes: 'Saved deployment note.' };
    const saved = await repositories.roomConfigurator.saveConfiguration(first.room.id, changed);
    expect(saved.configuration).toMatchObject({ targetTemperature: 24, notes: 'Saved deployment note.' });
    expect(first.configuration.targetTemperature).toBe(22);
  });

  it('updates physical allocation and stock without editing effective owner policy', async () => {
    const repositories = subject(); const before = await repositories.roomConfigurator.getSnapshot('room-master-suite');
    const candidate = before.devices.find((device) => device.id === 'candidate-spare-lock')!;
    const policy = { ownerControl: candidate.ownerControl, commands: candidate.ownerCommands.map((command) => command.code) };
    const allocated = await repositories.roomConfigurator.allocateDevice({ roomId: before.room.id, deviceRecordId: candidate.id });
    const after = allocated.devices.find((device) => device.id === candidate.id)!;
    expect(after).toMatchObject({ assignedRoomId: before.room.id, inventoryAvailable: 0, runtimeStatus: 'ONLINE', ownerControl: policy.ownerControl });
    expect(after.ownerCommands.map((command) => command.code)).toEqual(policy.commands);
    expect(allocated.room.deviceCount).toBe(before.room.deviceCount + 1);
    const returned = await repositories.roomConfigurator.unassignDevice(before.room.id, candidate.id);
    const unassigned = returned.devices.find((device) => device.id === candidate.id)!;
    expect(unassigned).toMatchObject({ inventoryAvailable: 1, runtimeStatus: 'UNPAIRED', ownerControl: policy.ownerControl });
    expect(unassigned.ownerCommands.map((command) => command.code)).toEqual(policy.commands);
  });

  it('blocks no-stock allocation and provides required category and command policies', async () => {
    const repositories = subject(); const snapshot = await repositories.roomConfigurator.getSnapshot('room-master-suite');
    await expect(repositories.roomConfigurator.allocateDevice({ roomId: snapshot.room.id, deviceRecordId: 'candidate-leak-no-stock' })).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(new Set(snapshot.devices.map((device) => device.category))).toEqual(new Set(['Climate', 'Lighting', 'Security & Sensors', 'Safety', 'Comfort']));
    expect(snapshot.devices.find((device) => device.deviceType === 'Smart Door Lock')?.ownerCommands.map((command) => command.code)).toEqual(['LOCK', 'UNLOCK']);
    expect(snapshot.devices.find((device) => device.deviceType === 'Motion Detector')?.ownerCommands).toEqual([]);
    expect(snapshot.devices.find((device) => device.deviceType === 'Smart Thermostat')?.ownerControl).toBe('READ_ONLY');
  });

  it('exposes an exact Villa Azure owner-policy context for the assigned AC instance', async () => {
    const repositories=subject(); const snapshot=await repositories.roomConfigurator.getSnapshot('room-master-suite'); const ac=snapshot.devices.find((device)=>device.deviceType==='AC Controller');
    expect(snapshot.property).toMatchObject({id:'azure',name:'Villa Azure',ownerAccessUserId:'user-karim-bennani',ownerAccessHouseId:'azure'}); expect(snapshot.ownerAccessRoomId).toBe(snapshot.room.id);
    expect(ac).toMatchObject({deviceInstanceId:'instance-room-master-suite-2',ownerAccessDeviceInstanceId:'instance-room-master-suite-2',assignedRoomId:'room-master-suite'});
    const workspace=await repositories.ownerDeviceAccess.getWorkspace(snapshot.property.ownerAccessUserId,snapshot.property.ownerAccessHouseId); expect(workspace.property.houseId).toBe(snapshot.property.id); expect(workspace.rooms.some((room)=>room.id===snapshot.ownerAccessRoomId)).toBe(true); expect(workspace.devices.some((device)=>device.instanceId===ac?.ownerAccessDeviceInstanceId&&device.roomId===snapshot.ownerAccessRoomId)).toBe(true);
  });
});
