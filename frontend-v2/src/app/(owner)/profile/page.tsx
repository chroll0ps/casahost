'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  BadgeCheck,
  Building2,
  CalendarDays,
  Cloud,
  KeyRound,
  Laptop,
  LockKeyhole,
  Mail,
  Phone,
  ShieldCheck,
  UserRound,
  UsersRound,
} from 'lucide-react';
import { OwnerCard, OwnerState } from '@/components/owner/OwnerUI';
import { useOwnerProfile } from '@/hooks/useOwnerProfile';
import { useHouses } from '@/hooks/useHouses';
import { useOwnerProperty } from '@/hooks/useOwnerProperty';
import { useRoomsByProperty } from '@/hooks/useRooms';
import { useDevicesByProperty } from '@/hooks/useDevices';
import { guestAccessApi } from '@/lib/guest-access/api';
import { useAuthStore } from '@/lib/stores/useAuthStore';

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || '?';
}

function UnavailableRow({ icon: Icon, title, detail }: { icon: typeof LockKeyhole; title: string; detail: string }) {
  return <div className="flex items-center gap-3 border-b border-[var(--owner-border)] py-3 last:border-0">
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[13px] bg-[var(--owner-accent-soft)] text-[var(--owner-accent)]"><Icon className="h-4 w-4" /></span>
    <span className="min-w-0 flex-1"><strong className="block text-[11px] font-medium text-[var(--owner-text)]">{title}</strong><span className="mt-0.5 block text-[9px] leading-4 text-[var(--owner-muted)]">{detail}</span></span>
    <span className="rounded-[8px] border border-[var(--owner-border)] bg-[var(--owner-surface-subtle)] px-2 py-1 text-[8px] font-semibold uppercase tracking-[0.08em] text-[var(--owner-muted)]">Unavailable</span>
  </div>;
}

export default function ProfilePage() {
  const profileQuery = useOwnerProfile();
  const authUser = useAuthStore((state) => state.user);
  const housesQuery = useHouses(profileQuery.data?.id ?? '');
  const { selectedProperty, selectedPropertyId } = useOwnerProperty();
  const roomsQuery = useRoomsByProperty(selectedPropertyId ?? '');
  const devicesQuery = useDevicesByProperty(selectedPropertyId ?? '');
  const guestsQuery = useQuery({
    queryKey: ['profile', 'guest-count', selectedPropertyId],
    queryFn: () => guestAccessApi.guests(selectedPropertyId ?? '', { limit: 200 }),
    enabled: Boolean(selectedPropertyId),
  });

  if (profileQuery.isLoading) return <OwnerState type="loading" title="Loading your profile" message="Your account details are being prepared." />;
  if (profileQuery.error || !profileQuery.data) return <OwnerState type="error" title="Profile unavailable" message="We couldn’t load your profile just now. Please try again." onRetry={() => { void profileQuery.refetch(); }} />;

  const profile = profileQuery.data;
  const displayName = profile.displayName || [profile.firstName, profile.lastName].filter(Boolean).join(' ').trim() || profile.email;
  const houses = housesQuery.data ?? [];
  const tenantCount = authUser?.tenants?.length ?? (authUser?.tenantId ? 1 : 0);
  const roleLabel = profile.role === 'VIP_OWNER' ? 'VIP Owner' : 'Owner';
  const propertyMetric = (loading: boolean, error: unknown, count: number) => loading ? '…' : error ? 'Unavailable' : String(count);

  return <div className="pb-8">
    <header className="mb-4">
      <h1 className="text-[27px] font-semibold tracking-[-0.04em] text-[var(--owner-text)]">Profile &amp; Account</h1>
      <p className="mt-1 text-[12px] text-[var(--owner-muted)]">Review the identity and account context returned by Casahost.</p>
    </header>

    <nav aria-label="Profile sections" className="mb-4 flex items-center gap-7 border-b border-[var(--owner-border)] px-1 text-[11px] font-medium">
      <span className="border-b-2 border-[var(--owner-accent)] px-1 pb-3 text-[var(--owner-accent)]">Profile</span>
      <Link href="/security" className="px-1 pb-3 text-[var(--owner-muted)] hover:text-[var(--owner-text)]">Security</Link>
      <Link href="/settings" className="px-1 pb-3 text-[var(--owner-muted)] hover:text-[var(--owner-text)]">Preferences</Link>
      <span aria-disabled="true" className="cursor-not-allowed px-1 pb-3 text-[#A8ABBA]">Billing &amp; Plan</span>
    </nav>

    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(280px,.85fr)]">
      <div className="min-w-0 space-y-4">
        <OwnerCard className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-sm font-semibold text-[var(--owner-text)]">Profile Information</h2><span className="rounded-[9px] border border-[var(--owner-border)] bg-[var(--owner-surface-subtle)] px-3 py-1.5 text-[9px] font-medium text-[var(--owner-muted)]">Read-only account data</span></div>
          <div className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-center">
            <div className="relative flex h-[96px] w-[96px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--owner-accent-soft)] text-2xl font-semibold text-[var(--owner-accent)]">
              {profile.photoUrl ? <>
                {/* The profile URL is server-provided and may be hosted outside Next's image allow-list. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={profile.photoUrl} alt={`${displayName} profile`} className="h-full w-full object-cover" />
              </> : initials(displayName)}
              <span className="absolute bottom-1 right-1 flex h-7 w-7 items-center justify-center rounded-full border-[3px] border-white bg-[var(--owner-accent)] text-white"><BadgeCheck className="h-3.5 w-3.5" /></span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2"><h2 className="truncate text-[18px] font-semibold text-[var(--owner-text)]">{displayName}</h2><span className="rounded-full bg-[var(--owner-accent-soft)] px-2 py-1 text-[9px] font-medium text-[var(--owner-accent)]">{roleLabel}</span></div>
              <div className="mt-3 space-y-2 text-[10px] text-[var(--owner-muted)]">
                <p className="flex items-center gap-2"><Mail className="h-3.5 w-3.5 text-[var(--owner-accent)]" /><span className="truncate">{profile.email}</span></p>
                <p className="flex items-center gap-2"><Phone className="h-3.5 w-3.5 text-[var(--owner-accent)]" />{profile.phone ?? 'Not added'}</p>
                <p className="flex items-center gap-2"><Building2 className="h-3.5 w-3.5 text-[var(--owner-accent)]" />{profile.address ?? 'Address not added'}</p>
              </div>
            </div>
          </div>

          <dl className="mt-5 grid grid-cols-2 divide-x divide-y divide-[var(--owner-border)] rounded-[13px] border border-[var(--owner-border)] sm:grid-cols-5 sm:divide-y-0">
            {[
              { label: 'Role', value: roleLabel },
              { label: 'Properties', value: housesQuery.isLoading ? '…' : String(houses.length) },
              { label: 'Rooms', value: propertyMetric(roomsQuery.isLoading, roomsQuery.error, roomsQuery.data?.length ?? 0) },
              { label: 'Devices', value: propertyMetric(devicesQuery.isLoading, devicesQuery.error, devicesQuery.data?.length ?? 0) },
              { label: 'Guests', value: propertyMetric(guestsQuery.isLoading, guestsQuery.error, guestsQuery.data?.length ?? 0) },
            ].map((item) => <div key={item.label} className="px-4 py-3"><dt className="text-[9px] text-[var(--owner-muted)]">{item.label}</dt><dd className="mt-1 truncate text-[11px] font-semibold capitalize text-[var(--owner-text)]">{item.value}</dd></div>)}
          </dl>
          <p className="mt-2 text-[9px] text-[var(--owner-muted)]">Room, device, and guest counts reflect {selectedProperty?.name ?? 'the selected authorized property'}.</p>
          {housesQuery.error ? <p role="alert" className="mt-3 rounded-[10px] border border-[#F7D4D4] bg-[#FFF7F7] p-3 text-[9px] text-[#B42318]">Property count is unavailable: {housesQuery.error.message}</p> : null}
        </OwnerCard>

        <OwnerCard className="p-5">
          <div className="flex items-start justify-between gap-3"><div><h2 className="text-sm font-semibold text-[var(--owner-text)]">Security &amp; sessions</h2><p className="mt-1 text-[10px] text-[var(--owner-muted)]">Review where your account is signed in and sign out devices you no longer use.</p></div><Laptop className="h-5 w-5 shrink-0 text-[var(--owner-accent)]" /></div>
          <Link href="/security" className="mt-4 flex items-center justify-between rounded-[12px] border border-[var(--owner-border)] bg-[var(--owner-surface-subtle)] px-4 py-3 text-[11px] font-semibold text-[var(--owner-text)] transition hover:border-[var(--owner-accent)] hover:text-[var(--owner-accent)]"><span>Open Security &amp; Sessions</span><span aria-hidden="true">→</span></Link>
        </OwnerCard>
      </div>

      <aside className="space-y-4">
        <OwnerCard className="p-5">
          <h2 className="text-sm font-semibold text-[var(--owner-text)]">Account Security</h2><p className="mt-1 text-[10px] text-[var(--owner-muted)]">Security controls require dedicated backend support.</p>
          <div className="mt-3">
            <UnavailableRow icon={LockKeyhole} title="Password" detail="Password changes are unavailable here." />
            <UnavailableRow icon={ShieldCheck} title="Two-Factor Authentication" detail="Enrollment status is not returned." />
            <UnavailableRow icon={Mail} title="Email Address" detail={profile.email} />
            <UnavailableRow icon={Phone} title="Phone Number" detail={profile.phone ?? 'Not provided'} />
          </div>
          <div className="mt-3 flex items-start gap-2 rounded-[11px] border border-dashed border-[var(--owner-border)] bg-[var(--owner-surface-subtle)] p-3"><KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-[var(--owner-muted)]" /><p className="text-[9px] leading-4 text-[var(--owner-muted)]">No change controls are offered until secure self-service endpoints are available.</p></div>
        </OwnerCard>

        <OwnerCard className="p-5">
          <h2 className="text-sm font-semibold text-[var(--owner-text)]">Account Overview</h2><p className="mt-1 text-[10px] text-[var(--owner-muted)]">Verified context from your current session.</p>
          <dl className="mt-3">
            <div className="flex items-center gap-3 border-b border-[var(--owner-border)] py-3"><span className="flex h-9 w-9 items-center justify-center rounded-[13px] bg-[var(--owner-accent-soft)] text-[var(--owner-accent)]"><UserRound className="h-4 w-4" /></span><span className="min-w-0 flex-1"><dt className="text-[9px] text-[var(--owner-muted)]">Authenticated identity</dt><dd className="truncate text-[11px] font-semibold text-[var(--owner-text)]">{displayName}</dd></span></div>
            <div className="flex items-center gap-3 border-b border-[var(--owner-border)] py-3"><span className="flex h-9 w-9 items-center justify-center rounded-[13px] bg-[#ECF9F2] text-[#20B15A]"><Building2 className="h-4 w-4" /></span><span className="min-w-0 flex-1"><dt className="text-[9px] text-[var(--owner-muted)]">Selected property</dt><dd className="truncate text-[11px] font-semibold text-[var(--owner-text)]">{selectedProperty?.name ?? 'No authorized property selected'}</dd></span></div>
            <div className="flex items-center gap-3 border-b border-[var(--owner-border)] py-3"><span className="flex h-9 w-9 items-center justify-center rounded-[13px] bg-[#FFF4E9] text-[#D97706]"><UsersRound className="h-4 w-4" /></span><span className="min-w-0 flex-1"><dt className="text-[9px] text-[var(--owner-muted)]">Tenant memberships</dt><dd className="text-[11px] font-semibold text-[var(--owner-text)]">{tenantCount}</dd></span></div>
            <div className="flex items-center gap-3 py-3"><span className="flex h-9 w-9 items-center justify-center rounded-[13px] bg-[#EEF4FF] text-[#4F7CF7]"><Cloud className="h-4 w-4" /></span><span className="min-w-0 flex-1"><dt className="text-[9px] text-[var(--owner-muted)]">Plan &amp; storage</dt><dd className="text-[10px] font-medium text-[var(--owner-muted)]">Not available from the Owner API</dd></span></div>
          </dl>
        </OwnerCard>

        <OwnerCard className="flex items-start gap-3 border-dashed p-4"><CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-[var(--owner-accent)]" /><div><h2 className="text-[11px] font-semibold text-[var(--owner-text)]">Account timeline</h2><p className="mt-1 text-[9px] leading-4 text-[var(--owner-muted)]">Membership start dates are not included in the authenticated user response, so no fabricated date is displayed.</p></div></OwnerCard>
      </aside>
    </div>
  </div>;
}
