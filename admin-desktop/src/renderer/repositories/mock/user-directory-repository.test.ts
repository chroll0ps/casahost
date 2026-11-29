import { describe, expect, it } from 'vitest';
import { createMockUserDirectoryStore } from './mock-user-directory-fixture';

describe('UserDirectoryRepository (Mock Store)', () => {
  it('returns full initial snapshot with metrics, properties, recent activity and new enrollments', () => {
    const store = createMockUserDirectoryStore();
    const snapshot = store.getSnapshot();

    expect(snapshot.metrics.totalUsers.count).toBe(512);
    expect(snapshot.metrics.vipOwners.count).toBe(86);
    expect(snapshot.metrics.activeSessions.count).toBe(132);
    expect(snapshot.metrics.temporaryGuestKeys.count).toBe(28);

    expect(snapshot.rows.length).toBeGreaterThanOrEqual(8);
    expect(snapshot.rows[0]?.displayName).toBe('Fatima Zahra');
    expect(snapshot.rows[0]?.role).toBe('VIP_OWNER');
    expect(snapshot.rows[0]?.assignedProperty?.name).toBe('Villa Noor');
    expect(snapshot.rows[0]?.activeDevices).toBe(3);

    expect(snapshot.properties.length).toBeGreaterThan(0);
    expect(snapshot.recentActivity.length).toBeGreaterThan(0);
    expect(snapshot.newEnrollments.length).toBeGreaterThan(0);
  });

  it('filters rows by role, property, and text search', () => {
    const store = createMockUserDirectoryStore();

    const vipOwners = store.getSnapshot({ role: 'VIP_OWNER' });
    expect(vipOwners.rows.every((r) => r.role === 'VIP_OWNER')).toBe(true);

    const oceanicUsers = store.getSnapshot({ propertyId: 'villa-oceanic' });
    expect(oceanicUsers.rows.every((r) => r.assignedProperty?.id === 'villa-oceanic')).toBe(true);

    const searched = store.getSnapshot({ search: 'Karim' });
    expect(searched.rows.some((r) => r.displayName.includes('Karim'))).toBe(true);
  });

  it('creates a new user and updates snapshot', () => {
    const store = createMockUserDirectoryStore();

    const updated = store.createUser({
      displayName: 'Test VIP User',
      email: 'test.vip@example.com',
      phone: '+212 6 99 99 99 99',
      role: 'VIP_OWNER',
      propertyId: 'villa-noor',
    });

    expect(updated.rows.some((r) => r.email === 'test.vip@example.com')).toBe(true);
    expect(updated.newEnrollments.some((e) => e.userName === 'Test VIP User')).toBe(true);
  });

  it('updates user status and revokes devices if revoked', () => {
    const store = createMockUserDirectoryStore();

    const snapshot = store.updateUserStatus('user-fatima-zahra', 'REVOKED');
    const user = snapshot.rows.find((r) => r.id === 'user-fatima-zahra');

    expect(user?.status).toBe('REVOKED');
    expect(user?.mobileActivation.status).toBe('REVOKED');
    expect(user?.activeDevices).toBe(0);
  });
});
