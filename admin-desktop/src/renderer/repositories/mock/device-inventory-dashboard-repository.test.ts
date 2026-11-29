// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createMockDatabase } from './mock-database';
import { createMockRepositories } from './mock-repositories';
import { MockScenarioController } from './mock-scenario';
import { createMockDeviceInventoryDashboardStore } from './mock-device-inventory-dashboard-fixture';

const subject = () => createMockRepositories(createMockDatabase(), new MockScenarioController()).deviceInventoryDashboard;

describe('device inventory dashboard repository', () => {
  it('returns all required supported models with complete metadata and consistent derived totals', async () => {
    const snapshot = await subject().getSnapshot({});
    expect(snapshot.catalog.map((model) => model.displayName)).toEqual(expect.arrayContaining(['Smart Door Lock', 'Smart Thermostat', 'AC Controller', 'Ceiling Light Controller', 'Accent LED Controller', 'Motion Detector', 'Presence Sensor', 'Window Contact Sensor', 'Water Leak Sensor', 'Smoke Detector', 'Air Quality Monitor', 'Smart Curtain Module', 'Gateway Hub']));
    expect(snapshot.catalog).toHaveLength(13);
    for (const model of snapshot.catalog) {
      expect(model.manufacturer.length).toBeGreaterThan(0); expect(model.modelCode).toMatch(/^CH-/); expect(model.connectivity.length).toBeGreaterThan(0); expect(model.powerType.length).toBeGreaterThan(0); expect(model.suitableRoomTypes.length).toBeGreaterThan(0); expect(model.capabilities.length).toBeGreaterThan(0); expect(model.commandCodes.length).toBeGreaterThan(0); expect(model.firmwareCompatibility.length).toBeGreaterThan(0);
    }
    expect(snapshot.metrics.totalUnits).toBe(snapshot.statusTotals.reduce((sum, item) => sum + item.count, 0));
    expect(snapshot.metrics.available).toBe(snapshot.statusTotals.find((item) => item.status === 'AVAILABLE')?.count);
    expect(snapshot.categoryTotals.reduce((sum, item) => sum + item.units, 0)).toBe(snapshot.metrics.totalUnits);
    expect(Object.fromEntries(snapshot.catalog.map((model) => [model.displayName, model.imagePosition]))).toEqual({ 'Smart Door Lock': 5, 'Smart Thermostat': 1, 'AC Controller': 2, 'Ceiling Light Controller': 3, 'Accent LED Controller': 4, 'Motion Detector': 6, 'Presence Sensor': 7, 'Window Contact Sensor': 8, 'Water Leak Sensor': 9, 'Smoke Detector': 10, 'Air Quality Monitor': 11, 'Smart Curtain Module': 12, 'Gateway Hub': 0 });
    expect(snapshot.statusTotals).toEqual([{ status: 'AVAILABLE', count: 9 }, { status: 'RESERVED', count: 17 }, { status: 'ALLOCATED', count: 13 }, { status: 'ATTENTION', count: 4 }, { status: 'RMA', count: 1 }, { status: 'RETIRED', count: 0 }]);
  });

  it('deep clones data and combines search, category, condition and allocation filters', async () => {
    const repository = subject(); const first = await repository.getSnapshot({});
    const filtered = await repository.getSnapshot({ category: 'SAFETY', condition: 'NEW', search: 'Smoke Detector' });
    expect(filtered.records).toHaveLength(1); expect(filtered.records[0]?.model.displayName).toBe('Smoke Detector');
    expect(filtered.records[0]?.units.every((unit) => unit.condition === 'NEW')).toBe(true);
    const allocated = await repository.getSnapshot({ status: 'ALLOCATED', propertyId: 'villa-azure' });
    expect(allocated.records.flatMap((record) => record.units).every((unit) => unit.status === 'ALLOCATED' && unit.propertyId === 'villa-azure')).toBe(true);
    expect(first.records[0]).not.toBe((await repository.getSnapshot({})).records[0]);
  });

  it('normalizes serials, rejects duplicates, propagates stock and never mutates owner permission revision', async () => {
    const repository = subject(); const before = await repository.getSnapshot({}); const model = before.catalog[0]!;
    const registered = await repository.registerDevice({ modelId: model.id, serialNumber: ' new-unit-400 ', condition: 'NEW', warehouseLocation: 'WH-Z9-B1', pairingIntent: 'DRAFT' });
    expect(registered.records.find((record) => record.model.id === model.id)?.units.some((unit) => unit.serialNumber === 'NEW-UNIT-400')).toBe(true);
    expect(registered.metrics.totalUnits).toBe(before.metrics.totalUnits + 1);
    await expect(repository.registerDevice({ modelId: model.id, serialNumber: 'new-unit-400', condition: 'NEW', warehouseLocation: 'WH-Z9-B1', pairingIntent: 'DRAFT' })).rejects.toMatchObject({ code: 'CONFLICT' });
    const unit = registered.records.find((record) => record.model.id === model.id)!.units.find((item) => item.serialNumber === 'NEW-UNIT-400')!;
    const reserved = await repository.reserveUnit({ unitId: unit.id, propertyId: 'villa-azure', roomId: 'room-master-suite' });
    expect(reserved.records.flatMap((record) => record.units).find((item) => item.id === unit.id)).toMatchObject({ status: 'RESERVED', propertyId: 'villa-azure', roomId: 'room-master-suite' });
    expect(reserved.ownerPermissionRevision).toBe(before.ownerPermissionRevision);
    const released = await repository.releaseUnit(unit.id);
    expect(released.records.flatMap((record) => record.units).find((item) => item.id === unit.id)).toMatchObject({ status: 'AVAILABLE' });
    expect(released.ownerPermissionRevision).toBe(before.ownerPermissionRevision);
  });

  it('supports a true-empty inventory snapshot and protects installed units from attention changes', async () => {
    const empty = createMockDeviceInventoryDashboardStore('EMPTY').getSnapshot({});
    expect(empty.metrics.totalUnits).toBe(0); expect(empty.records).toEqual([]); expect(empty.visibleUnitCount).toBe(0);
    const repository = subject(); const snapshot = await repository.getSnapshot({}); const installed = snapshot.records.flatMap((record) => record.units).find((unit) => unit.status === 'ALLOCATED')!;
    await expect(repository.markAttention(installed.id)).rejects.toMatchObject({ code: 'VALIDATION' });
    const available = snapshot.records.flatMap((record) => record.units).find((unit) => unit.status === 'AVAILABLE')!;
    const attention = await repository.markAttention(available.id);
    expect(attention.metrics.available).toBe(snapshot.metrics.available - 1); expect(attention.metrics.attention).toBe(snapshot.metrics.attention + 1); expect(attention.ownerPermissionRevision).toBe(snapshot.ownerPermissionRevision);
  });
});
