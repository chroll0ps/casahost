import type { IsoDateTime, UserId } from '../../types/domain';
import type {
  ActiveSessionRow,
  ActivationPinState,
  SecurityAuditLogRow,
  TrustedDeviceRow,
  UserDetailsProfile,
  UserDetailsRepository,
  UserDetailsSnapshot,
  WebLoginQrState,
} from '../interfaces';

export const mockYoussefBenkiraneSnapshot: UserDetailsSnapshot = {
  user: {
    id: 'user-youssef-benkirane' as UserId,
    displayName: 'Youssef Benkirane',
    email: 'youssef.benkirane@example.com',
    phone: '+212 6 12 34 56 78',
    role: 'VIP_OWNER',
    roleLabel: 'VIP Owner',
    isPrimaryOwner: true,
    status: 'ACTIVE',
    statusLabel: 'Active',
    statusDescription: 'All systems normal',
    avatarPosition: 1,
    memberSinceDate: '14 Jan 2024',
    memberSinceAgo: '16 months ago',
    assignedProperty: {
      id: 'villa-oceanic',
      name: 'Villa Oceanic',
      city: 'Casablanca',
      country: 'Morocco',
    },
  },
  activationPin: {
    pin: '724918',
    expiresAt: new Date(Date.now() + 877_000).toISOString() as IsoDateTime,
    remainingSeconds: 877,
    status: 'ACTIVE',
  },
  webLoginQr: {
    challengeId: 'qr-challenge-yb-01',
    qrPayload: 'casahost://login/web?challenge=ch_yb724918_e8f1&exp=1787149999',
    expiresAt: new Date(Date.now() + 52_000).toISOString() as IsoDateTime,
    remainingSeconds: 52,
    status: 'PENDING',
  },
  trustedDevices: [
    {
      id: 'dev-iphone-15',
      displayName: 'iPhone 15 Pro Max',
      platform: 'IOS',
      typeLabel: 'Mobile',
      lastSeenAgo: '2 min ago',
      status: 'TRUSTED',
      ipAddress: '41.135.24.11',
    },
    {
      id: 'dev-macbook-16',
      displayName: 'MacBook Pro 16"',
      platform: 'MACOS',
      typeLabel: 'Desktop',
      lastSeenAgo: '1 hour ago',
      status: 'TRUSTED',
      ipAddress: '41.135.24.11',
    },
    {
      id: 'dev-ipad-air',
      displayName: 'iPad Air (5th Gen)',
      platform: 'IOS',
      typeLabel: 'Tablet',
      lastSeenAgo: '3 days ago',
      status: 'TRUSTED',
      ipAddress: '196.200.14.88',
    },
    {
      id: 'dev-windows-pc',
      displayName: 'Windows PC',
      platform: 'WINDOWS',
      typeLabel: 'Desktop',
      lastSeenAgo: '7 days ago',
      status: 'TRUSTED',
      ipAddress: '196.200.14.88',
    },
  ],
  activeSessions: [
    {
      id: 'session-mobile-01',
      sessionName: 'Casahost Mobile App',
      platform: 'MOBILE',
      location: 'Casablanca, MA',
      ipAddress: '41.135.24.11',
      startedAgo: '2 min ago',
      isCurrent: true,
    },
    {
      id: 'session-web-02',
      sessionName: 'Web Dashboard',
      platform: 'WEB',
      location: 'Casablanca, MA',
      ipAddress: '41.135.24.11',
      startedAgo: '1 hour ago',
      isCurrent: false,
    },
  ],
  auditLogs: [
    {
      id: 'audit-01',
      eventType: 'PIN_GENERATED',
      eventLabel: 'PIN Generated',
      details: 'Mobile activation PIN generated',
      timeAgo: '2 min ago',
      outcome: 'SUCCESS',
    },
    {
      id: 'audit-02',
      eventType: 'WEB_LOGIN',
      eventLabel: 'Web Login',
      details: 'QR login from Web Dashboard',
      timeAgo: '1 hour ago',
      outcome: 'FAILURE',
    },
    {
      id: 'audit-03',
      eventType: 'PASSWORD_CHANGED',
      eventLabel: 'Password Changed',
      details: 'Password changed',
      timeAgo: '3 days ago',
      outcome: 'SUCCESS',
    },
    {
      id: 'audit-04',
      eventType: 'NEW_DEVICE_ADDED',
      eventLabel: 'New Device Added',
      details: 'iPad Air (5th Gen) trusted',
      timeAgo: '3 days ago',
      outcome: 'SUCCESS',
    },
    {
      id: 'audit-05',
      eventType: 'PIN_INVALIDATED',
      eventLabel: 'PIN Invalidated',
      details: 'Activation PIN invalidated',
      timeAgo: '7 days ago',
      outcome: 'FAILURE',
    },
  ],
};

function generateRandom6DigitPin(): string {
  const pin = Math.floor(100000 + Math.random() * 900000);
  return pin.toString();
}

type MutableUserDetailsSnapshot = {
  user: UserDetailsProfile;
  activationPin: ActivationPinState;
  webLoginQr: WebLoginQrState;
  trustedDevices: TrustedDeviceRow[];
  activeSessions: ActiveSessionRow[];
  auditLogs: SecurityAuditLogRow[];
};

export function createMockUserDetailsStore(): UserDetailsRepository {
  const userMap = new Map<string, MutableUserDetailsSnapshot>();

  // Initialize with Youssef Benkirane
  userMap.set('user-youssef-benkirane', structuredClone(mockYoussefBenkiraneSnapshot) as MutableUserDetailsSnapshot);
  userMap.set('youssef-benkirane', structuredClone(mockYoussefBenkiraneSnapshot) as MutableUserDetailsSnapshot);

  function getOrCreateUser(userId: UserId): MutableUserDetailsSnapshot {
    const existing = userMap.get(userId);
    if (existing) return existing;

    // Fallback template for any user ID
    const normalizedName = userId.replace('user-', '').replaceAll('-', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const profile: UserDetailsProfile = {
      id: userId,
      displayName: normalizedName || 'Casahost Client',
      email: `${userId.replace('user-', '')}@example.com`,
      phone: '+212 6 00 11 22 33',
      role: 'VIP_OWNER',
      roleLabel: 'VIP Owner',
      isPrimaryOwner: true,
      status: 'ACTIVE',
      statusLabel: 'Active',
      statusDescription: 'All systems normal',
      avatarPosition: 0,
      memberSinceDate: '01 Jan 2025',
      memberSinceAgo: '7 months ago',
      assignedProperty: {
        id: 'villa-noor',
        name: 'Villa Noor',
        city: 'Marrakech',
        country: 'Morocco',
      },
    };

    const snapshot: MutableUserDetailsSnapshot = {
      user: profile,
      activationPin: {
        pin: generateRandom6DigitPin(),
        expiresAt: new Date(Date.now() + 900_000).toISOString() as IsoDateTime,
        remainingSeconds: 900,
        status: 'ACTIVE',
      },
      webLoginQr: {
        challengeId: `qr-${userId}-${Date.now()}`,
        qrPayload: `casahost://login/web?challenge=ch_${userId}_${Date.now()}`,
        expiresAt: new Date(Date.now() + 60_000).toISOString() as IsoDateTime,
        remainingSeconds: 60,
        status: 'PENDING',
      },
      trustedDevices: [
        {
          id: `dev-${userId}-01`,
          displayName: 'Primary Mobile Device',
          platform: 'IOS',
          typeLabel: 'Mobile',
          lastSeenAgo: 'Just now',
          status: 'TRUSTED',
        },
      ],
      activeSessions: [
        {
          id: `session-${userId}-01`,
          sessionName: 'Admin Workspace Session',
          platform: 'WEB',
          location: 'Casablanca, MA',
          ipAddress: '196.200.14.88',
          startedAgo: 'Just now',
          isCurrent: true,
        },
      ],
      auditLogs: [
        {
          id: `audit-${userId}-01`,
          eventType: 'PIN_GENERATED',
          eventLabel: 'PIN Generated',
          details: 'Initial activation PIN issued',
          timeAgo: 'Just now',
          outcome: 'SUCCESS',
        },
      ],
    };

    userMap.set(userId, snapshot);
    return snapshot;
  }

  return {
    getSnapshot(userId: UserId): Promise<UserDetailsSnapshot> {
      return Promise.resolve(structuredClone(getOrCreateUser(userId)));
    },

    regenerateActivationPin(userId: UserId): Promise<ActivationPinState> {
      const user = getOrCreateUser(userId);
      const newPin = generateRandom6DigitPin();
      const expiresAt = new Date(Date.now() + 900_000).toISOString() as IsoDateTime;

      user.activationPin = {
        pin: newPin,
        expiresAt,
        remainingSeconds: 900,
        status: 'ACTIVE',
      };

      const newAudit: SecurityAuditLogRow = {
        id: `audit-${Date.now()}`,
        eventType: 'PIN_GENERATED',
        eventLabel: 'PIN Generated',
        details: 'Mobile activation PIN generated',
        timeAgo: 'Just now',
        outcome: 'SUCCESS',
      };

      user.auditLogs = [newAudit, ...user.auditLogs];
      return Promise.resolve(structuredClone(user.activationPin));
    },

    invalidateActivationPin(userId: UserId): Promise<ActivationPinState> {
      const user = getOrCreateUser(userId);
      user.activationPin = {
        pin: user.activationPin.pin,
        expiresAt: new Date().toISOString() as IsoDateTime,
        remainingSeconds: 0,
        status: 'REVOKED',
      };

      const newAudit: SecurityAuditLogRow = {
        id: `audit-${Date.now()}`,
        eventType: 'PIN_INVALIDATED',
        eventLabel: 'PIN Invalidated',
        details: 'Activation PIN invalidated by administrator',
        timeAgo: 'Just now',
        outcome: 'FAILURE',
      };

      user.auditLogs = [newAudit, ...user.auditLogs];
      return Promise.resolve(structuredClone(user.activationPin));
    },

    refreshWebLoginQr(userId: UserId): Promise<WebLoginQrState> {
      const user = getOrCreateUser(userId);
      const challengeId = `qr-${Date.now()}`;
      user.webLoginQr = {
        challengeId,
        qrPayload: `casahost://login/web?challenge=ch_${challengeId}&exp=${Date.now() + 60_000}`,
        expiresAt: new Date(Date.now() + 60_000).toISOString() as IsoDateTime,
        remainingSeconds: 60,
        status: 'PENDING',
      };

      return Promise.resolve(structuredClone(user.webLoginQr));
    },

    revokeTrustedDevice(userId: UserId, deviceId: string): Promise<readonly TrustedDeviceRow[]> {
      const user = getOrCreateUser(userId);
      const targetDevice = user.trustedDevices.find((d) => d.id === deviceId);
      user.trustedDevices = user.trustedDevices.filter((d) => d.id !== deviceId);

      const newAudit: SecurityAuditLogRow = {
        id: `audit-${Date.now()}`,
        eventType: 'DEVICE_REVOKED',
        eventLabel: 'Device Revoked',
        details: targetDevice ? `${targetDevice.displayName} access revoked` : 'Trusted device removed',
        timeAgo: 'Just now',
        outcome: 'FAILURE',
      };

      user.auditLogs = [newAudit, ...user.auditLogs];
      return Promise.resolve(structuredClone(user.trustedDevices));
    },

    signOutAllOtherSessions(userId: UserId): Promise<readonly ActiveSessionRow[]> {
      const user = getOrCreateUser(userId);
      user.activeSessions = user.activeSessions.filter((s) => s.isCurrent);

      const newAudit: SecurityAuditLogRow = {
        id: `audit-${Date.now()}`,
        eventType: 'SESSIONS_TERMINATED',
        eventLabel: 'Sessions Terminated',
        details: 'All other active sessions signed out',
        timeAgo: 'Just now',
        outcome: 'SUCCESS',
      };

      user.auditLogs = [newAudit, ...user.auditLogs];
      return Promise.resolve(structuredClone(user.activeSessions));
    },
  };
}
