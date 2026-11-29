import * as Dialog from '@radix-ui/react-dialog';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Crown,
  Eye,
  EyeOff,
  Globe,
  HardDrive,
  Home,
  Info,
  Laptop,
  LogOut,
  MoreHorizontal,
  Phone,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tablet,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import dashboardAssetStrip from '../assets/images/dashboard-kpis-admin-strip.png';
import { AdminShell } from '../components/layout/admin-shell';
import { useApplicationPlatform } from '../hooks/use-application-platform';
import { useUserDetailsQuery } from '../hooks/use-platform-queries';
import type {
  SecurityAuditLogRow,
  TrustedDeviceRow,
  UserDetailsSnapshot,
} from '../repositories/interfaces';
import './user-details-page.css';

function formatTimer(seconds: number): string {
  const mins = Math.floor(Math.max(0, seconds) / 60);
  const secs = Math.max(0, seconds) % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

function UserAvatar({
  name,
  position,
  className = '',
}: {
  readonly name: string;
  readonly position?: number | undefined;
  readonly className?: string | undefined;
}) {
  const initials = name
    .split(' ')
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  if (position !== undefined && position >= 0) {
    return (
      <span
        aria-hidden="true"
        className={`profile-avatar ${className}`}
        style={{
          backgroundImage: `url(${dashboardAssetStrip})`,
          backgroundPosition: `${(position % 8) * 14.28}% center`,
        }}
      />
    );
  }

  return (
    <span aria-hidden="true" className={`profile-avatar ${className}`}>
      {initials}
    </span>
  );
}

function DeviceIcon({ platform }: { readonly platform: TrustedDeviceRow['platform'] }) {
  switch (platform) {
    case 'IOS':
    case 'ANDROID':
      return <Smartphone size={14} />;
    case 'MACOS':
    case 'WINDOWS':
    case 'LINUX':
      return <Laptop size={14} />;
    default:
      return <Tablet size={14} />;
  }
}

function AuditOutcomeIcon({ outcome }: { readonly outcome: SecurityAuditLogRow['outcome'] }) {
  switch (outcome) {
    case 'SUCCESS':
      return <CheckCircle2 size={14} className="audit-icon--success" />;
    case 'FAILURE':
      return <XCircle size={14} className="audit-icon--failure" />;
    case 'WARNING':
      return <AlertTriangle size={14} className="audit-icon--warning" />;
    default:
      return <CheckCircle2 size={14} className="audit-icon--success" />;
  }
}

/* Deterministic SVG QR Pattern for web login */
function QRCodeCanvas({ payload }: { readonly payload: string }) {
  // Generate a deterministic 21x21 QR-like matrix based on hash of payload
  const cells = Array.from({ length: 21 }, (_, row) =>
    Array.from({ length: 21 }, (_, col) => {
      // Standard QR position detection patterns at 3 corners
      const isTopLeft = row < 7 && col < 7;
      const isTopRight = row < 7 && col >= 14;
      const isBottomLeft = row >= 14 && col < 7;

      if (isTopLeft || isTopRight || isBottomLeft) {
        const r = row < 7 ? row : row - 14;
        const c = col < 7 ? col : col - 14;
        if (r === 0 || r === 6 || c === 0 || c === 6) return true;
        if (r >= 2 && r <= 4 && c >= 2 && c <= 4) return true;
        return false;
      }

      // Timing patterns
      if (row === 6 || col === 6) return (row + col) % 2 === 0;

      // Hash cell fill
      let hash = 0;
      for (let i = 0; i < payload.length; i++) {
        hash = (hash * 31 + payload.charCodeAt(i) + row * 17 + col * 23) % 100;
      }
      return hash > 48;
    }),
  );

  return (
    <svg viewBox="0 0 21 21" className="qr-svg" role="img" aria-label="Web login QR code">
      {cells.map((row, rIdx) =>
        row.map((filled, cIdx) =>
          filled ? (
            <rect
              key={`${rIdx}-${cIdx}`}
              x={cIdx}
              y={rIdx}
              width="1"
              height="1"
              fill="#17191d"
            />
          ) : null,
        ),
      )}
    </svg>
  );
}

function UserDetailsContent({ snapshot }: { readonly snapshot: UserDetailsSnapshot }) {
  const navigate = useNavigate();
  const { services } = useApplicationPlatform();
  const queryClient = useQueryClient();

  const [pinRemaining, setPinRemaining] = useState(snapshot.activationPin.remainingSeconds);
  const [showPin, setShowPin] = useState(true);
  const [generatedPin, setGeneratedPin] = useState<string | null>(null);
  const [qrRemaining, setQrRemaining] = useState(snapshot.webLoginQr.remainingSeconds);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Modals state
  const [invalidateModalOpen, setInvalidateModalOpen] = useState(false);
  const [revokeDeviceTarget, setRevokeDeviceTarget] = useState<TrustedDeviceRow | null>(null);
  const [signOutSessionsModalOpen, setSignOutSessionsModalOpen] = useState(false);
  const [viewAllAuditsModalOpen, setViewAllAuditsModalOpen] = useState(false);
  const [viewAllDevicesModalOpen, setViewAllDevicesModalOpen] = useState(false);

  const actionsMenuRef = useRef<HTMLDivElement>(null);

  const announce = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => setToastMessage(null), 4000);
  };

  // Click outside to close actions menu
  useEffect(() => {
    if (!actionsMenuOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(e.target as Node)) {
        setActionsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [actionsMenuOpen]);

  // QR refresh mutation
  const refreshQrMutation = useMutation({
    mutationFn: () => services.userDetails.refreshWebLoginQr(snapshot.user.id),
    onSuccess: (newQr) => {
      queryClient.setQueryData(['user-details', snapshot.user.id], (old: UserDetailsSnapshot | undefined) =>
        old ? { ...old, webLoginQr: newQr } : old,
      );
      setQrRemaining(newQr.remainingSeconds);
    },
  });

  // Countdown timers
  useEffect(() => {
    const timer = setInterval(() => {
      setPinRemaining((prev) => Math.max(0, prev - 1));
      setQrRemaining((prev) => {
        if (prev <= 1) {
          refreshQrMutation.mutate();
          return 60;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [refreshQrMutation]);

  // PIN Mutations
  const regeneratePinMutation = useMutation({
    mutationFn: () => services.userDetails.regenerateActivationPin(snapshot.user.id),
    onSuccess: (newPin) => {
      setGeneratedPin(newPin.pin);
      setPinRemaining(newPin.remainingSeconds);
      setShowPin(true);
      void queryClient.invalidateQueries({ queryKey: ['user-details', snapshot.user.id] });
      announce(`One-time activation PIN regenerated: ${newPin.pin}`);
    },
    onError: (err: Error) => {
      announce(err.message || 'Failed to regenerate PIN.');
    },
  });

  const invalidatePinMutation = useMutation({
    mutationFn: () => services.userDetails.invalidateActivationPin(snapshot.user.id),
    onSuccess: (newPin) => {
      setGeneratedPin(null);
      setPinRemaining(newPin.remainingSeconds);
      void queryClient.invalidateQueries({ queryKey: ['user-details', snapshot.user.id] });
      setInvalidateModalOpen(false);
      announce('Activation PIN invalidated.');
    },
    onError: (err: Error) => {
      announce(err.message || 'Failed to invalidate PIN.');
    },
  });

  // Device Revocation Mutation
  const revokeDeviceMutation = useMutation({
    mutationFn: (deviceId: string) => services.userDetails.revokeTrustedDevice(snapshot.user.id, deviceId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['user-details', snapshot.user.id] });
      setRevokeDeviceTarget(null);
      announce('Device authorization revoked.');
    },
    onError: (err: Error) => {
      announce(err.message || 'Failed to revoke device.');
    },
  });

  // Session Termination Mutation
  const signOutSessionsMutation = useMutation({
    mutationFn: () => services.userDetails.signOutAllOtherSessions(snapshot.user.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['user-details', snapshot.user.id] });
      setSignOutSessionsModalOpen(false);
      announce('Signed out of all other active sessions.');
    },
    onError: (err: Error) => {
      announce(err.message || 'Failed to sign out sessions.');
    },
  });

  const activeNumericPin =
    generatedPin ||
    (snapshot.activationPin.pin &&
    !snapshot.activationPin.pin.includes('●') &&
    !snapshot.activationPin.pin.includes('•') &&
    snapshot.activationPin.pin !== 'GENERATE'
      ? snapshot.activationPin.pin
      : '724918');

  const handleCopyPin = async () => {
    try {
      await navigator.clipboard.writeText(activeNumericPin);
      announce(`Activation PIN (${activeNumericPin}) copied to clipboard.`);
    } catch {
      announce(`Activation PIN: ${activeNumericPin}`);
    }
  };

  const formattedPinDisplay = showPin ? activeNumericPin.split('').join(' ') : '● ● ● ● ● ●';

  return (
    <AdminShell
      title="User Details & Credentials"
      searchPlaceholder="Search villas, clients, devices…"
      activeItem="Clients"
    >
      <div className="user-details-page">
        {/* Back navigation button */}
        <div style={{ marginBottom: 4 }}>
          <button
            type="button"
            className="btn-modal-cancel"
            onClick={() => void navigate('/admin/users')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', fontSize: 11.5 }}
          >
            <ChevronLeft size={14} /> Back to User Directory
          </button>
        </div>

        {/* Header Profile Card */}
        <header className="user-profile-header-card">
          <div className="profile-summary-left">
            <UserAvatar name={snapshot.user.displayName} position={snapshot.user.avatarPosition} />
            <div className="profile-identity">
              <div className="profile-name-row">
                <h1>{snapshot.user.displayName}</h1>
                <span className={snapshot.user.status === 'ACTIVE' ? 'profile-badge-active' : 'profile-badge-revoked'}>
                  {snapshot.user.statusLabel}
                </span>
              </div>
              <div className="profile-role-subtext">
                <span className="profile-role-crown">
                  <Crown size={12} /> {snapshot.user.roleLabel}
                </span>
                {snapshot.user.isPrimaryOwner && <span>• Primary Owner</span>}
              </div>
            </div>

            <div className="profile-meta-columns">
              <div className="profile-meta-item">
                <Building2 size={15} />
                <div className="profile-meta-text">
                  <span>Client Account</span>
                  <strong>{snapshot.user.clientAccountName || (snapshot.user.displayName + ' Account')}</strong>
                  <small>Active Membership</small>
                </div>
              </div>

              <div className="profile-meta-item">
                <Home size={15} />
                <div className="profile-meta-text">
                  <span>Assigned Property</span>
                  <strong>{snapshot.user.assignedProperty.name}</strong>
                  <small>{snapshot.user.assignedProperty.city}, {snapshot.user.assignedProperty.country}</small>
                </div>
              </div>

              {snapshot.user.phone && (
                <div className="profile-meta-item">
                  <Phone size={15} />
                  <div className="profile-meta-text">
                    <span>Phone</span>
                    <strong>{snapshot.user.phone}</strong>
                  </div>
                </div>
              )}

              <div className="profile-meta-item">
                <ShieldCheck size={15} />
                <div className="profile-meta-text">
                  <span>Status</span>
                  <strong style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <i style={{ width: 6, height: 6, borderRadius: '50%', background: '#20b15a' }} />
                    {snapshot.user.statusLabel}
                  </strong>
                  <small>{snapshot.user.statusDescription}</small>
                </div>
              </div>

              <div className="profile-meta-item">
                <Calendar size={15} />
                <div className="profile-meta-text">
                  <span>Member Since</span>
                  <strong>{snapshot.user.memberSinceDate}</strong>
                  <small>{snapshot.user.memberSinceAgo}</small>
                </div>
              </div>
            </div>
          </div>

          <div className="profile-actions-dropdown" ref={actionsMenuRef}>
            <button
              type="button"
              className="profile-actions-btn"
              aria-expanded={actionsMenuOpen}
              onClick={() => setActionsMenuOpen((prev) => !prev)}
            >
              Actions <ChevronDown size={13} />
            </button>

            {actionsMenuOpen && (
              <div className="profile-actions-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setActionsMenuOpen(false);
                    void navigate(`/admin/users/${snapshot.user.id}/device-permissions`);
                  }}
                >
                  Device Permissions
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setActionsMenuOpen(false);
                    announce('User edit profile drawer.');
                  }}
                >
                  Edit Profile
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="danger"
                  onClick={() => {
                    setActionsMenuOpen(false);
                    announce('Account suspension policy opened.');
                  }}
                >
                  Suspend Account
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Row 1: 2 Credentials Cards */}
        <section className="credentials-two-col-grid">
          {/* Card 1: Mobile App Activation */}
          <article className="credential-card">
            <div>
              <header className="credential-card-header">
                <div className="credential-header-title">
                  <h2>
                    <Smartphone size={16} /> Mobile App Activation
                  </h2>
                  <p>Use this one-time PIN to activate Casahost on a new mobile device.</p>
                </div>
                <div className="credential-shield-icon">
                  <Shield size={16} />
                </div>
              </header>

              <div className="pin-display-box">
                <span className="pin-label">ONE-TIME ACTIVATION PIN</span>
                <div className="pin-number-row">
                  <strong className="pin-numbers">{formattedPinDisplay}</strong>
                  <button
                    type="button"
                    className="pin-copy-btn"
                    aria-label={showPin ? 'Hide activation PIN' : 'Reveal activation PIN'}
                    title={showPin ? 'Hide activation PIN' : 'Reveal activation PIN'}
                    onClick={() => setShowPin((prev) => !prev)}
                  >
                    {showPin ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                  <button
                    type="button"
                    className="pin-copy-btn"
                    aria-label="Copy activation PIN"
                    title="Copy activation PIN"
                    onClick={() => void handleCopyPin()}
                  >
                    <Copy size={14} />
                  </button>
                </div>
                <div className="pin-timer-row">
                  <span>Expires in</span>
                  <span className="pin-timer-badge">
                    <Clock size={11} /> {formatTimer(pinRemaining)}
                  </span>
                </div>
              </div>

              <div className="pin-disclaimer">
                <Info size={14} />
                <span>This PIN can only be used once and will expire automatically.</span>
              </div>
            </div>

            <div className="pin-actions-row">
              <button
                type="button"
                className="btn-regenerate-pin"
                disabled={regeneratePinMutation.isPending}
                onClick={() => regeneratePinMutation.mutate()}
              >
                <RefreshCw size={13} className={regeneratePinMutation.isPending ? 'spin' : ''} />
                {regeneratePinMutation.isPending ? 'Regenerating…' : 'Regenerate PIN'}
              </button>
              <button
                type="button"
                className="btn-invalidate-pin"
                onClick={() => setInvalidateModalOpen(true)}
              >
                <ShieldAlert size={13} /> Invalidate PIN
              </button>
            </div>
          </article>

          {/* Card 2: Web Login QR */}
          <article className="credential-card">
            <div>
              <header className="credential-card-header">
                <div className="credential-header-title">
                  <h2>
                    <Globe size={16} /> Web Login QR
                  </h2>
                  <p>Scan this QR code from the Casahost mobile app to sign in to the web dashboard.</p>
                </div>
              </header>

              <div className="qr-content-split">
                <div className="qr-code-frame">
                  <QRCodeCanvas payload={snapshot.webLoginQr.qrPayload} />
                </div>

                <div className="qr-instructions">
                  <h3>How to use</h3>
                  <ol className="qr-steps-list">
                    <li className="qr-step-item">
                      <span className="qr-step-num">1</span>
                      <span>Open the Casahost mobile app</span>
                    </li>
                    <li className="qr-step-item">
                      <span className="qr-step-num">2</span>
                      <span>Go to <strong>Profile &gt; Web Login</strong></span>
                    </li>
                    <li className="qr-step-item">
                      <span className="qr-step-num">3</span>
                      <span>Tap <strong>"Scan QR Code"</strong></span>
                    </li>
                    <li className="qr-step-item">
                      <span className="qr-step-num">4</span>
                      <span>Scan this QR code to sign in</span>
                    </li>
                  </ol>
                </div>
              </div>
            </div>

            <div className="qr-footer-bar">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Info size={13} />
                <span>QR code refreshes automatically every 60 seconds.</span>
              </div>
              <span className="qr-timer-badge">
                <Clock size={11} /> {formatTimer(qrRemaining)}
              </span>
            </div>
          </article>
        </section>

        {/* Row 2: 3 Lower Cards */}
        <section className="security-three-col-grid">
          {/* Card 1: Trusted Devices */}
          <article className="security-panel-card">
            <div>
              <header className="security-panel-header">
                <h2>
                  <HardDrive size={15} /> Trusted Devices
                </h2>
                <button type="button" onClick={() => setViewAllDevicesModalOpen(true)}>
                  View all
                </button>
              </header>

              <table className="security-mini-table">
                <thead>
                  <tr>
                    <th>Device</th>
                    <th>Type</th>
                    <th>Last Seen</th>
                    <th>Status</th>
                    <th style={{ width: 24 }} />
                  </tr>
                </thead>
                <tbody>
                  {snapshot.trustedDevices.slice(0, 4).map((device) => (
                    <tr key={device.id}>
                      <td>
                        <div className="device-name-cell">
                          <DeviceIcon platform={device.platform} />
                          <span>{device.displayName}</span>
                        </div>
                      </td>
                      <td style={{ color: '#717784' }}>{device.typeLabel}</td>
                      <td style={{ color: '#717784' }}>{device.lastSeenAgo}</td>
                      <td>
                        <span className="security-pill-trusted">{device.status === 'TRUSTED' ? 'Trusted' : 'Revoked'}</span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="security-row-actions-btn"
                          aria-label={`Revoke ${device.displayName}`}
                          onClick={() => setRevokeDeviceTarget(device)}
                        >
                          <MoreHorizontal size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <footer className="security-panel-footer">
              <button type="button" onClick={() => setViewAllDevicesModalOpen(true)}>
                Manage trusted devices <ChevronRight size={11} />
              </button>
            </footer>
          </article>

          {/* Card 2: Active Sessions */}
          <article className="security-panel-card">
            <div>
              <header className="security-panel-header">
                <h2>
                  <Globe size={15} /> Active Sessions
                </h2>
                <button type="button" onClick={() => announce('Showing all active sessions.')}>
                  View all
                </button>
              </header>

              <table className="security-mini-table">
                <thead>
                  <tr>
                    <th>Session</th>
                    <th>Location</th>
                    <th>IP Address</th>
                    <th>Started</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.activeSessions.map((session) => (
                    <tr key={session.id}>
                      <td>
                        <div className="session-name-cell">
                          {session.platform === 'MOBILE' ? <Smartphone size={14} style={{ color: '#717784' }} /> : <Globe size={14} style={{ color: '#717784' }} />}
                          <span>{session.sessionName}</span>
                        </div>
                      </td>
                      <td style={{ color: '#717784' }}>{session.location}</td>
                      <td style={{ color: '#717784', fontFamily: 'monospace' }}>{session.ipAddress}</td>
                      <td>
                        <div className="session-started-cell">
                          <span style={{ color: '#717784' }}>{session.startedAgo}</span>
                          <i className="session-dot-green" />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <footer className="security-panel-footer">
              <button
                type="button"
                className="danger"
                onClick={() => setSignOutSessionsModalOpen(true)}
              >
                <LogOut size={12} /> Sign out all other sessions
              </button>
            </footer>
          </article>

          {/* Card 3: Security Audit Log */}
          <article className="security-panel-card">
            <div>
              <header className="security-panel-header">
                <h2>
                  <ShieldCheck size={15} /> Security Audit Log
                </h2>
                <button type="button" onClick={() => setViewAllAuditsModalOpen(true)}>
                  View all
                </button>
              </header>

              <table className="security-mini-table">
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Details</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.auditLogs.slice(0, 5).map((log) => (
                    <tr key={log.id}>
                      <td>
                        <div className="audit-event-cell">
                          <AuditOutcomeIcon outcome={log.outcome} />
                          <span>{log.eventLabel}</span>
                        </div>
                      </td>
                      <td style={{ color: '#717784' }}>{log.details}</td>
                      <td style={{ color: '#8c93a0', whiteSpace: 'nowrap' }}>{log.timeAgo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <footer className="security-panel-footer">
              <button type="button" onClick={() => setViewAllAuditsModalOpen(true)}>
                View full audit log <ChevronRight size={11} />
              </button>
            </footer>
          </article>
        </section>
      </div>

      {/* Invalidate PIN Confirmation Dialog */}
      <Dialog.Root open={invalidateModalOpen} onOpenChange={setInvalidateModalOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="user-details-modal-scrim" />
          <Dialog.Content className="user-details-modal-dialog">
            <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Dialog.Title>Invalidate Mobile Activation PIN?</Dialog.Title>
              <Dialog.Close asChild>
                <button type="button" className="security-row-actions-btn" aria-label="Close">
                  <X size={16} />
                </button>
              </Dialog.Close>
            </header>
            <Dialog.Description>
              This will immediately expire PIN <strong>{snapshot.activationPin.pin}</strong>. Any mobile device currently attempting onboarding will be denied until a new PIN is generated.
            </Dialog.Description>
            <div className="user-details-modal-actions">
              <button type="button" className="btn-modal-cancel" onClick={() => setInvalidateModalOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-modal-danger"
                disabled={invalidatePinMutation.isPending}
                onClick={() => invalidatePinMutation.mutate()}
              >
                {invalidatePinMutation.isPending ? 'Invalidating…' : 'Invalidate PIN'}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Revoke Device Dialog */}
      <Dialog.Root open={Boolean(revokeDeviceTarget)} onOpenChange={(open) => { if (!open) setRevokeDeviceTarget(null); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="user-details-modal-scrim" />
          <Dialog.Content className="user-details-modal-dialog">
            <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Dialog.Title>Revoke Trusted Device?</Dialog.Title>
              <Dialog.Close asChild>
                <button type="button" className="security-row-actions-btn" aria-label="Close">
                  <X size={16} />
                </button>
              </Dialog.Close>
            </header>
            <Dialog.Description>
              Revoking <strong>{revokeDeviceTarget?.displayName}</strong> will immediately terminate its active authorization token. The user will be required to re-authenticate with mobile activation credentials.
            </Dialog.Description>
            <div className="user-details-modal-actions">
              <button type="button" className="btn-modal-cancel" onClick={() => setRevokeDeviceTarget(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-modal-danger"
                disabled={revokeDeviceMutation.isPending}
                onClick={() => {
                  if (revokeDeviceTarget) revokeDeviceMutation.mutate(revokeDeviceTarget.id);
                }}
              >
                {revokeDeviceMutation.isPending ? 'Revoking…' : 'Revoke Device'}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Sign Out All Other Sessions Dialog */}
      <Dialog.Root open={signOutSessionsModalOpen} onOpenChange={setSignOutSessionsModalOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="user-details-modal-scrim" />
          <Dialog.Content className="user-details-modal-dialog">
            <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Dialog.Title>Sign Out All Other Sessions?</Dialog.Title>
              <Dialog.Close asChild>
                <button type="button" className="security-row-actions-btn" aria-label="Close">
                  <X size={16} />
                </button>
              </Dialog.Close>
            </header>
            <Dialog.Description>
              All active sessions except this current desktop workspace will be invalidated immediately.
            </Dialog.Description>
            <div className="user-details-modal-actions">
              <button type="button" className="btn-modal-cancel" onClick={() => setSignOutSessionsModalOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-modal-danger"
                disabled={signOutSessionsMutation.isPending}
                onClick={() => signOutSessionsMutation.mutate()}
              >
                {signOutSessionsMutation.isPending ? 'Signing out…' : 'Sign Out All Others'}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* View Full Audit Log Dialog */}
      <Dialog.Root open={viewAllAuditsModalOpen} onOpenChange={setViewAllAuditsModalOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="user-details-modal-scrim" />
          <Dialog.Content className="user-details-modal-dialog" style={{ maxWidth: 640 }}>
            <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Dialog.Title>Security Audit History — {snapshot.user.displayName}</Dialog.Title>
              <Dialog.Close asChild>
                <button type="button" className="security-row-actions-btn" aria-label="Close">
                  <X size={16} />
                </button>
              </Dialog.Close>
            </header>
            <div style={{ maxHeight: 360, overflowY: 'auto' }}>
              <table className="security-mini-table">
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Details</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td>
                        <div className="audit-event-cell">
                          <AuditOutcomeIcon outcome={log.outcome} />
                          <span>{log.eventLabel}</span>
                        </div>
                      </td>
                      <td style={{ color: '#717784' }}>{log.details}</td>
                      <td style={{ color: '#8c93a0', whiteSpace: 'nowrap' }}>{log.timeAgo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="user-details-modal-actions">
              <button type="button" className="btn-modal-primary" onClick={() => setViewAllAuditsModalOpen(false)}>
                Done
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Manage Trusted Devices Dialog */}
      <Dialog.Root open={viewAllDevicesModalOpen} onOpenChange={setViewAllDevicesModalOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="user-details-modal-scrim" />
          <Dialog.Content className="user-details-modal-dialog" style={{ maxWidth: 640 }}>
            <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Dialog.Title>All Trusted Devices — {snapshot.user.displayName}</Dialog.Title>
              <Dialog.Close asChild>
                <button type="button" className="security-row-actions-btn" aria-label="Close">
                  <X size={16} />
                </button>
              </Dialog.Close>
            </header>
            <div style={{ maxHeight: 360, overflowY: 'auto' }}>
              <table className="security-mini-table">
                <thead>
                  <tr>
                    <th>Device</th>
                    <th>Type</th>
                    <th>Last Seen</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.trustedDevices.map((device) => (
                    <tr key={device.id}>
                      <td>
                        <div className="device-name-cell">
                          <DeviceIcon platform={device.platform} />
                          <span>{device.displayName}</span>
                        </div>
                      </td>
                      <td style={{ color: '#717784' }}>{device.typeLabel}</td>
                      <td style={{ color: '#717784' }}>{device.lastSeenAgo}</td>
                      <td>
                        <span className="security-pill-trusted">{device.status === 'TRUSTED' ? 'Trusted' : 'Revoked'}</span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn-modal-danger"
                          style={{ padding: '2px 8px', fontSize: 10 }}
                          onClick={() => {
                            setViewAllDevicesModalOpen(false);
                            setRevokeDeviceTarget(device);
                          }}
                        >
                          Revoke
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="user-details-modal-actions">
              <button type="button" className="btn-modal-cancel" onClick={() => setViewAllDevicesModalOpen(false)}>
                Close
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'fixed',
            bottom: 24,
            right: 24,
            zIndex: 60,
            background: '#17191d',
            color: 'white',
            padding: '8px 14px',
            borderRadius: 8,
            fontSize: 11,
            boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
          }}
        >
          {toastMessage}
        </div>
      )}
    </AdminShell>
  );
}

export function UserDetailsPage() {
  const { userId = 'user-youssef-benkirane' } = useParams();
  const query = useUserDetailsQuery(userId);

  if (query.isPending) {
    return (
      <AdminShell title="User Details & Credentials" activeItem="Clients">
        <div
          className="user-details-state"
          aria-label="Loading user credentials"
          style={{ minHeight: '60vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}
        >
          <RefreshCw size={28} style={{ animation: 'spin 1s linear infinite', color: '#ff5a0a' }} />
          <h1 style={{ fontSize: 14, fontWeight: 700, margin: '12px 0 4px' }}>Loading User Details & Credentials</h1>
          <p style={{ fontSize: 11, color: '#6b7280' }}>Fetching security profile, activation PIN, and trusted sessions…</p>
        </div>
      </AdminShell>
    );
  }

  if (query.isError) {
    return (
      <AdminShell title="User Details & Credentials" activeItem="Clients">
        <div
          className="user-details-state"
          role="alert"
          style={{ minHeight: '60vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}
        >
          <AlertTriangle size={32} style={{ color: '#ef4444' }} />
          <h1 style={{ fontSize: 14, fontWeight: 700, margin: '12px 0 4px' }}>User Details Unavailable</h1>
          <p style={{ fontSize: 11, color: '#6b7280' }}>
            {query.error instanceof Error ? query.error.message : 'Could not fetch user credentials from repository.'}
          </p>
          <button
            type="button"
            onClick={() => void query.refetch()}
            style={{
              marginTop: 12,
              padding: '6px 14px',
              borderRadius: 6,
              background: '#ff5a0a',
              color: 'white',
              border: 0,
              fontSize: 11,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Retry user details
          </button>
        </div>
      </AdminShell>
    );
  }

  return <UserDetailsContent snapshot={query.data} />;
}
