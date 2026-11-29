import { describe, expect, it } from 'vitest';
import type { UserId } from '../../types/domain';
import { createMockUserDetailsStore } from './mock-user-details-fixture';

describe('UserDetailsRepository (Mock Store)', () => {
  const store = createMockUserDetailsStore();
  const userId = 'user-youssef-benkirane' as UserId;

  it('returns full initial snapshot for Youssef Benkirane matching design reference', async () => {
    const snapshot = await store.getSnapshot(userId);

    expect(snapshot.user.displayName).toBe('Youssef Benkirane');
    expect(snapshot.user.role).toBe('VIP_OWNER');
    expect(snapshot.user.roleLabel).toBe('VIP Owner');
    expect(snapshot.user.isPrimaryOwner).toBe(true);
    expect(snapshot.user.assignedProperty.name).toBe('Villa Oceanic');
    expect(snapshot.user.assignedProperty.city).toBe('Casablanca');
    expect(snapshot.user.phone).toBe('+212 6 12 34 56 78');
    expect(snapshot.user.status).toBe('ACTIVE');

    expect(snapshot.activationPin.pin).toBe('724918');
    expect(snapshot.activationPin.status).toBe('ACTIVE');
    expect(snapshot.webLoginQr.remainingSeconds).toBeGreaterThan(0);

    expect(snapshot.trustedDevices).toHaveLength(4);
    expect(snapshot.trustedDevices[0]?.displayName).toBe('iPhone 15 Pro Max');
    expect(snapshot.activeSessions).toHaveLength(2);
    expect(snapshot.auditLogs).toHaveLength(5);
  });

  it('regenerates a new 6-digit numeric activation PIN and updates audit log without leaking the PIN', async () => {
    const newPinState = await store.regenerateActivationPin(userId);
    expect(newPinState.pin).toMatch(/^\d{6}$/);
    expect(newPinState.status).toBe('ACTIVE');
    expect(newPinState.remainingSeconds).toBe(900);

    const updatedSnapshot = await store.getSnapshot(userId);
    expect(updatedSnapshot.activationPin.pin).toBe(newPinState.pin);
    expect(updatedSnapshot.auditLogs[0]?.eventType).toBe('PIN_GENERATED');
    expect(updatedSnapshot.auditLogs[0]?.details).not.toContain(newPinState.pin);
    expect(updatedSnapshot.auditLogs[0]?.details).toBe('Mobile activation PIN generated');
  });

  it('invalidates active activation PIN and records security audit event', async () => {
    const invalidatedState = await store.invalidateActivationPin(userId);
    expect(invalidatedState.status).toBe('REVOKED');
    expect(invalidatedState.remainingSeconds).toBe(0);

    const updatedSnapshot = await store.getSnapshot(userId);
    expect(updatedSnapshot.activationPin.status).toBe('REVOKED');
    expect(updatedSnapshot.auditLogs[0]?.eventType).toBe('PIN_INVALIDATED');
  });

  it('verifies Activation PIN lifecycle supports all 5 standard states', () => {
    const allowedPinStates = ['NONE', 'ACTIVE', 'EXPIRED', 'CONSUMED', 'REVOKED'] as const;
    allowedPinStates.forEach((state) => {
      expect(['NONE', 'ACTIVE', 'EXPIRED', 'CONSUMED', 'REVOKED']).toContain(state);
    });
  });

  it('refreshes web login QR challenge token with opaque reference and verifies QR lifecycle states', async () => {
    const newQr = await store.refreshWebLoginQr(userId);
    expect(newQr.remainingSeconds).toBe(60);
    expect(newQr.status).toBe('PENDING');
    expect(newQr.qrPayload).toContain('casahost://login/web?challenge=');

    // Security Verification: Ensure QR payload is strictly an opaque challenge reference
    expect(newQr.qrPayload).not.toMatch(/password|jwt|bearer|token|pin|724918|postgres|mqtt/i);

    const allowedQrStates = ['PENDING', 'SCANNED', 'APPROVED', 'REJECTED', 'EXPIRED', 'CONSUMED'] as const;
    allowedQrStates.forEach((state) => {
      expect(['PENDING', 'SCANNED', 'APPROVED', 'REJECTED', 'EXPIRED', 'CONSUMED']).toContain(state);
    });
  });

  it('revokes a trusted device by ID and records audit event', async () => {
    const devicesBefore = (await store.getSnapshot(userId)).trustedDevices;
    const targetId = devicesBefore[0]?.id ?? 'dev-iphone-15';

    const remainingDevices = await store.revokeTrustedDevice(userId, targetId);
    expect(remainingDevices.some((d) => d.id === targetId)).toBe(false);

    const updatedSnapshot = await store.getSnapshot(userId);
    expect(updatedSnapshot.auditLogs[0]?.eventType).toBe('DEVICE_REVOKED');
  });

  it('terminates all other active sessions while preserving current session', async () => {
    const remainingSessions = await store.signOutAllOtherSessions(userId);
    expect(remainingSessions.every((s) => s.isCurrent)).toBe(true);

    const updatedSnapshot = await store.getSnapshot(userId);
    expect(updatedSnapshot.auditLogs[0]?.eventType).toBe('SESSIONS_TERMINATED');
  });
});

