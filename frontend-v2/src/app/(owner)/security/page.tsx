'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, Laptop, LogOut, Monitor, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import { OwnerCard, OwnerState } from '@/components/owner/OwnerUI';
import { OwnerButton } from '@/components/owner/OwnerPrimitives';
import { notifyOwner } from '@/components/owner/OwnerNotifications';
import { useOwnerSecuritySessions, useRevokeOtherOwnerSecuritySessions, useRevokeOwnerSecuritySession } from '@/hooks/useOwnerSecuritySessions';
import type { OwnerSecuritySession } from '@/lib/security/sessions-service';

function deviceLabel(session: OwnerSecuritySession): string {
  const platform = (session.platform ?? '').toUpperCase();
  const clientType = (session.clientType ?? '').toUpperCase();
  if (clientType === 'WEB') {
    if (platform === 'WINDOWS') return 'Web on Windows';
    if (platform === 'MACOS') return 'Web on Mac';
    if (platform === 'LINUX') return 'Web on Linux';
    if (platform === 'IOS') return 'Web on iPhone';
    if (platform === 'ANDROID') return 'Web on Android';
    return 'Web device';
  }
  if (platform === 'IOS') return 'iPhone';
  if (platform === 'ANDROID') return 'Android device';
  if (platform === 'WINDOWS') return 'Windows PC';
  if (platform === 'MACOS') return 'Mac';
  return clientType === 'MOBILE' ? 'Mobile device' : 'Unknown device';
}

function timestampLabel(value?: string | null): string {
  if (!value) return 'Activity unavailable';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Activity unavailable';
  const minutes = Math.max(0, Math.round((Date.now() - date.getTime()) / 60000));
  if (minutes < 1) return 'Active now';
  if (minutes < 60) return `Last active ${minutes} min ago`;
  return `Last active ${new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date)}`;
}

function DeviceIcon({ session }: { session: OwnerSecuritySession }) {
  const platform = (session.platform ?? '').toUpperCase();
  return platform === 'IOS' || platform === 'ANDROID'
    ? <Smartphone className="h-5 w-5" aria-hidden="true" />
    : platform === 'WINDOWS' || platform === 'MACOS' || platform === 'LINUX'
      ? <Laptop className="h-5 w-5" aria-hidden="true" />
      : <Monitor className="h-5 w-5" aria-hidden="true" />;
}

function SessionRow({ session, onRevoke }: { session: OwnerSecuritySession; onRevoke: () => void }) {
  const label = deviceLabel(session);
  return <li className="flex items-center gap-3 border-b border-[var(--owner-border)] px-4 py-4 last:border-0">
    <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] ${session.currentSession ? 'bg-[var(--owner-success-soft)] text-[var(--owner-success)]' : 'bg-[var(--owner-surface-subtle)] text-[var(--owner-muted)]'}`}><DeviceIcon session={session} /></span>
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${session.currentSession ? 'bg-[var(--owner-success)]' : 'bg-[var(--owner-muted)]'}`} /><p className="truncate text-[13px] font-semibold text-[var(--owner-text)]">{label}</p></div>
      <p className={`mt-1 text-[10px] ${session.currentSession ? 'text-[var(--owner-success)]' : 'text-[var(--owner-muted)]'}`}>{session.currentSession ? 'This device · Signed in' : timestampLabel(session.lastSeenAt ?? session.createdAt)}</p>
    </div>
    {session.trustedDeviceId != null ? <span className="hidden items-center gap-1 rounded-full bg-[var(--owner-success-soft)] px-2 py-1 text-[9px] font-semibold text-[var(--owner-success)] sm:inline-flex"><ShieldCheck className="h-3 w-3" aria-hidden="true" />Trusted</span> : null}
    {session.currentSession ? <span className="rounded-full bg-[var(--owner-success-soft)] px-2.5 py-1.5 text-[9px] font-semibold text-[var(--owner-success)]">This device</span> : <button type="button" onClick={onRevoke} className="rounded-[9px] border border-[var(--owner-border)] px-2.5 py-2 text-[10px] font-semibold text-[var(--owner-muted)] transition hover:border-[var(--owner-danger)] hover:text-[var(--owner-danger)]">Sign out</button>}
  </li>;
}

export default function SecuritySessionsPage() {
  const query = useOwnerSecuritySessions();
  const revokeOne = useRevokeOwnerSecuritySession();
  const revokeOthers = useRevokeOtherOwnerSecuritySessions();
  const [confirm, setConfirm] = React.useState<{ type: 'one' | 'others'; id?: number } | null>(null);
  const activeSessions = React.useMemo(() => (query.data ?? []).filter((session) => !session.status || session.status === 'ACTIVE').sort((a, b) => Number(b.currentSession) - Number(a.currentSession)), [query.data]);

  const performRevoke = async () => {
    if (!confirm) return;
    const action = confirm;
    setConfirm(null);
    try {
      if (action.type === 'one' && action.id != null) {
        await revokeOne.mutateAsync(action.id);
        notifyOwner({ tone: 'success', title: 'Device signed out', message: 'That device no longer has access.' });
      } else {
        await revokeOthers.mutateAsync();
        notifyOwner({ tone: 'success', title: 'Other devices signed out', message: 'This device stays signed in.' });
      }
    } catch {
      notifyOwner({ tone: 'error', title: 'Couldn’t sign out device', message: 'Please try again.' });
    }
  };

  if (query.isPending) return <OwnerState type="loading" title="Loading security" message="Your signed-in devices are being prepared." />;
  if (query.isError) return <OwnerState type="error" title="Security sessions unavailable" message="We couldn’t load your signed-in devices just now. Please try again." onRetry={() => void query.refetch()} />;

  const hasOther = activeSessions.some((session) => !session.currentSession);
  return <div className="pb-8">
    <header className="mb-5 flex items-start gap-3">
      <Link href="/profile" aria-label="Back to profile" className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--owner-border)] text-[var(--owner-muted)] transition hover:border-[var(--owner-accent)] hover:text-[var(--owner-accent)]"><ArrowLeft className="h-4 w-4" /></Link>
      <div><p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--owner-accent)]">Account security</p><h1 className="mt-1 text-[27px] font-semibold tracking-[-0.04em] text-[var(--owner-text)]">Security &amp; Sessions</h1><p className="mt-1 text-[12px] text-[var(--owner-muted)]">See where your CASAHOST account is signed in.</p></div>
    </header>

    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
      <OwnerCard className="overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-[var(--owner-border)] px-5 py-4"><div><h2 className="text-sm font-semibold text-[var(--owner-text)]">Active sessions</h2><p className="mt-1 text-[10px] text-[var(--owner-muted)]">Only your current account sessions are shown.</p></div><button type="button" aria-label="Refresh sessions" onClick={() => void query.refetch()} className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--owner-muted)] hover:bg-[var(--owner-surface-subtle)] hover:text-[var(--owner-accent)]"><RefreshCw className="h-3.5 w-3.5" /></button></div>
        {activeSessions.length ? <ul aria-label="Active sessions">{activeSessions.map((session) => <SessionRow key={session.id} session={session} onRevoke={() => setConfirm({ type: 'one', id: session.id })} />)}</ul> : <div className="px-6 py-14 text-center"><CheckCircle2 className="mx-auto h-8 w-8 text-[var(--owner-success)]" /><h2 className="mt-3 text-sm font-semibold text-[var(--owner-text)]">No active sessions</h2><p className="mt-1 text-[11px] text-[var(--owner-muted)]">This account is only signed in on this device.</p></div>}
      </OwnerCard>

      <aside className="space-y-4">
        <OwnerCard className="p-5"><div className="flex items-start gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-[13px] bg-[var(--owner-accent-soft)] text-[var(--owner-accent)]"><ShieldCheck className="h-5 w-5" /></span><div><h2 className="text-sm font-semibold text-[var(--owner-text)]">Stay in control</h2><p className="mt-1 text-[10px] leading-4 text-[var(--owner-muted)]">Sign out a device you no longer recognize. Your current device will stay connected.</p></div></div>{hasOther ? <OwnerButton variant="danger" className="mt-4 w-full" onClick={() => setConfirm({ type: 'others' })}><LogOut className="h-4 w-4" />Sign out other devices</OwnerButton> : null}</OwnerCard>
        <OwnerCard className="p-5"><h2 className="text-sm font-semibold text-[var(--owner-text)]">Account</h2><p className="mt-1 text-[10px] leading-4 text-[var(--owner-muted)]">Manage your identity details from your profile.</p><Link href="/profile" className="mt-4 inline-flex items-center text-[11px] font-semibold text-[var(--owner-accent)] hover:underline">Back to profile</Link></OwnerCard>
      </aside>
    </div>

    {confirm ? <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#14161B]/35 px-5 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="security-confirm-title"><div className="w-full max-w-[360px] rounded-[20px] border border-white/60 bg-white p-5 shadow-[0_20px_60px_rgba(20,22,27,.22)]"><h2 id="security-confirm-title" className="text-base font-semibold text-[var(--owner-text)]">{confirm.type === 'others' ? 'Sign out other devices?' : 'Sign out this device?'}</h2><p className="mt-2 text-[11px] leading-5 text-[var(--owner-muted)]">{confirm.type === 'others' ? 'Every other active session will need to sign in again. This device will stay connected.' : 'This device will lose access to your account.'}</p><div className="mt-5 flex justify-end gap-2"><OwnerButton variant="secondary" onClick={() => setConfirm(null)}>Keep signed in</OwnerButton><OwnerButton variant="danger" loading={revokeOne.isPending || revokeOthers.isPending} onClick={() => void performRevoke()}>Sign out</OwnerButton></div></div></div> : null}
  </div>;
}
