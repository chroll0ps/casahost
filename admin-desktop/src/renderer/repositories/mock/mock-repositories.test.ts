// @vitest-environment node

import { describe, expect, it } from 'vitest';

import type { DeviceInstanceId, HouseId, RoomId } from '../../types/domain';
import { createMockDatabase } from './mock-database';
import { createMockRepositories } from './mock-repositories';
import { MockScenarioController } from './mock-scenario';

function createSubject(options: ConstructorParameters<typeof MockScenarioController>[0] = {}) {
  const database = createMockDatabase();
  const scenario = new MockScenarioController(options);
  return { database, scenario, repositories: createMockRepositories(database, scenario) };
}

describe('mock repository contracts', () => {
  it('supports pagination, search, and filters without exposing raw arrays', async () => {
    const { repositories } = createSubject();
    const firstPage = await repositories.houses.list({ page: 1, pageSize: 1 });
    expect(firstPage).toMatchObject({ page: 1, pageSize: 1, totalItems: 2, totalPages: 2 });
    const search = await repositories.houses.list({ page: 1, pageSize: 20, search: 'oceanic' });
    expect(search.items.map((house) => house.name)).toEqual(['Villa Oceanic']);
    const inventory = await repositories.deviceInventory.list({ page: 1, pageSize: 20, status: 'AVAILABLE' });
    expect(inventory.items).toHaveLength(1);
  });

  it('persists mutations through the shared database', async () => {
    const { repositories } = createSubject();
    const created = await repositories.houses.create({
      code: 'VH-0099',
      name: 'Villa Test',
      address: { line1: 'Test address', city: 'Rabat', countryCode: 'MA' },
    });
    await expect(repositories.houses.getById(created.id)).resolves.toEqual(created);
    const updated = await repositories.houses.update(created.id, { status: 'IN_SETUP' });
    expect(updated.status).toBe('IN_SETUP');
  });

  it('reports conflicts and not-found records with stable errors', async () => {
    const { repositories } = createSubject();
    await expect(
      repositories.houses.create({
        code: 'VH-0021',
        name: 'Duplicate',
        address: { line1: 'Duplicate', city: 'Casablanca', countryCode: 'MA' },
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(repositories.houses.getById('missing' as HouseId)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('prevents assigning an installed device to a room in another property', async () => {
    const { repositories } = createSubject();
    await expect(
      repositories.deviceInstances.assignToRoom(
        'device-ac-ms-001' as DeviceInstanceId,
        'room-noor-master-suite' as RoomId,
      ),
    ).rejects.toMatchObject({
      code: 'VALIDATION',
      message: 'Device and room must belong to the same property.',
    });
  });

  it('simulates deterministic latency and controlled next-request failures', async () => {
    const { repositories, scenario } = createSubject({ latencyMs: 1 });
    scenario.configure({ failureMode: 'NEXT_REQUEST', failureMessage: 'Offline scenario.' });
    await expect(repositories.dashboard.getSnapshot()).rejects.toMatchObject({
      code: 'UNAVAILABLE',
      message: 'Offline scenario.',
    });
    await expect(repositories.dashboard.getSnapshot()).resolves.toMatchObject({
      totalManagedHouses: 128,
    });
  });

  it('models mock admin session lifecycle behind AuthRepository', async () => {
    const { repositories } = createSubject();
    await expect(repositories.auth.getCurrentAdmin()).resolves.toBeNull();
    await expect(
      repositories.auth.login({ identifier: 'admin@casahost.local', password: 'wrong' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await repositories.auth.login({ identifier: 'admin@casahost.local', password: 'password' });
    await expect(repositories.auth.getCurrentAdmin()).resolves.toMatchObject({
      email: 'admin@casahost.local',
    });
    await repositories.auth.logout();
    await expect(repositories.auth.getCurrentAdmin()).resolves.toBeNull();
  });
});
