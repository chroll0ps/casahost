'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Bell, ChevronDown, FileClock, Headphones, LogOut, Settings, UserRound } from 'lucide-react';
import * as Popover from '@radix-ui/react-popover';
import { CasahostLogo } from '@/components/ui/CasahostLogo';
import { useCurrentUser } from '@/hooks/useAuth';
import { isUnauthorizedAuthError, resolveAuthBootstrapState } from '@/lib/auth/auth-bootstrap-state';
import { RealtimeProvider } from '@/components/realtime/RealtimeProvider';
import { useAuthStore } from '@/lib/stores/useAuthStore';
import { OwnerNotificationViewport } from '@/components/owner/OwnerNotifications';
import { OwnerCommandPalette } from '@/components/owner/OwnerCommandPalette';
import { OwnerMenu } from '@/components/owner/OwnerPrimitives';
import { ownerNavigation } from '@/components/owner/owner-navigation';
import { CasahostLoadingScreen } from '@/components/owner/CasahostLoadingScreen';
import { OwnerState } from '@/components/owner/OwnerUI';
import { rememberLastOwnerRoute, safeOwnerReturnPath } from '@/lib/auth/route-guard';
import { IntelligenceExperience } from '@/components/intelligence/IntelligenceExperience';
import '@/components/owner/OwnerShell.css';

function initials(name?: string) {
  return (name ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || '?';
}

function blockAuthenticatedLoginLink(event: React.MouseEvent<HTMLDivElement>): void {
  const target = event.target as HTMLElement | null;
  const anchor = target?.closest('a');
  const href = anchor?.getAttribute('href');
  if (!href || typeof window === 'undefined') return;
  try {
    const destination = new URL(href, window.location.href);
    if (destination.origin === window.location.origin && destination.pathname === '/login') {
      // OwnerLayout is rendered only after `/api/auth/me` succeeds. Cancel the
      // link at capture time so an authenticated click never reaches the
      // router or composes the public login shell.
      event.preventDefault();
      event.stopPropagation();
    }
  } catch {
    // Invalid hrefs are left to the browser/Next router's normal handling.
  }
}

export default function OwnerLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { logout } = useAuthStore();
  const { data: user, error: userError, isLoading: userLoading, refetch } = useCurrentUser();
  const [mounted, setMounted] = React.useState(false);
  const navigationRef = React.useRef<HTMLElement>(null);
  React.useEffect(() => setMounted(true), []);
  React.useEffect(() => {
    // The HttpOnly WebSession and /api/auth/me are the only authentication
    // authority. Persisted Zustand state is merely a rendering hint and can
    // never keep the workspace open after the server rejects the cookie.
    const authState = resolveAuthBootstrapState({ mounted, pending: userLoading, user, error: userError });
    if (authState === 'UNAUTHENTICATED' || (authState === 'ERROR' && !userError && !user)) {
      const returnPath = safeOwnerReturnPath(pathname);
      router.replace(returnPath ? `/login?next=${encodeURIComponent(returnPath)}` : '/login');
    }
  }, [mounted, pathname, user, userError, userLoading, router]);
  React.useEffect(() => {
    if (!mounted || !user || !pathname) return;
    rememberLastOwnerRoute(pathname, window.location.search, window.location.hash);
  }, [mounted, pathname, user]);
  React.useEffect(() => {
    const navigation = navigationRef.current;
    const selected = navigation?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!navigation || !selected || !window.matchMedia('(max-width: 767px)').matches) return;
    navigation.scrollTo({ left: Math.max(0, selected.offsetLeft - 8), behavior: 'auto' });
  }, [pathname]);
  const authState = resolveAuthBootstrapState({ mounted, pending: userLoading, user, error: userError });
  if (authState === 'LOADING') return <CasahostLoadingScreen />;
  // Never render a cached Owner shell after the canonical bootstrap has
  // rejected the session. React Query can retain previous data alongside an
  // error during a refetch, so the error state must be treated as signed out
  // until `/api/auth/me` succeeds again.
  if (authState === 'UNAUTHENTICATED' || authState === 'ERROR') {
    const unauthorized = isUnauthorizedAuthError(userError);
    const message = unauthorized
      ? 'Your session has expired. Please sign in again.'
      : userError && typeof userError === 'object' && 'status' in userError && (userError as { status?: unknown }).status === 403
        ? 'This account is not authorized for the Owner workspace.'
        : 'Unable to connect to CASAHOST right now. Please check your connection and try again.';
    return (
      <OwnerState
        type="error"
        title={unauthorized ? 'Sign-in required' : 'Owner workspace unavailable'}
        message={message}
        onRetry={() => {
          if (unauthorized) {
            router.replace('/login');
            return;
          }
          void refetch();
        }}
      />
    );
  }
  if (!user) return <OwnerState type="error" title="Owner workspace unavailable" message="Your account could not be verified. Please try again." onRetry={() => void refetch()} />;
  const displayUser = user;
  const displayName = displayUser?.name ?? 'Owner';
  const displayRole = displayUser?.role?.replaceAll('_', ' ') ?? 'Owner';
  return <RealtimeProvider><div className="owner-workspace owner-shell" onClickCapture={blockAuthenticatedLoginLink}>
    <OwnerNotificationViewport key={displayUser?.id} />
    <div className="owner-sidebar-column">
      <Link href="/dashboard" className="owner-brand" aria-label="Casahost home"><CasahostLogo size={35} textColor="text-[var(--owner-text)]" /></Link>
      <aside className="owner-sidebar"><nav ref={navigationRef} className="owner-nav scrollbar-hidden" aria-label="Main navigation">
        {ownerNavigation.map(({ label, href, icon: Icon }) => href === '/assistant' ? <button key={href} type="button" className="owner-nav-link" aria-current={pathname === href ? 'page' : undefined} onClick={() => window.dispatchEvent(new CustomEvent('casahost-open-intelligence'))}><span className="owner-nav-icon"><Icon aria-hidden="true" /></span><span>{label}</span></button> : <Link key={href} className="owner-nav-link" href={href} aria-current={pathname === href || pathname.startsWith(`${href}/`) ? 'page' : undefined}><span className="owner-nav-icon"><Icon aria-hidden="true" /></span><span>{label}</span></Link>)}
      </nav><Popover.Root><Popover.Trigger asChild><button type="button" className="owner-nav-link owner-help"><Headphones size={19} /><span>Need help?</span></button></Popover.Trigger><Popover.Portal><Popover.Content className="owner-menu" side="right" sideOffset={12}><h2 className="p-2 text-sm font-semibold">Workspace help</h2><p className="px-2 pb-3 text-xs leading-5 text-[var(--owner-text-muted)]">Find property activity or manage your account preferences.</p><Link className="owner-menu-item" href="/activity"><FileClock size={16} />Property activity</Link><Link className="owner-menu-item" href="/settings"><Settings size={16} />Settings</Link></Popover.Content></Popover.Portal></Popover.Root></aside>
    </div>
    <div className="owner-main-column"><header className="owner-topbar">
      <OwnerCommandPalette key={displayUser?.id} />
      <Popover.Root><Popover.Trigger asChild><button type="button" className="owner-icon-button" aria-label="Notifications"><Bell size={20} strokeWidth={1.6} /></button></Popover.Trigger><Popover.Portal><Popover.Content align="end" sideOffset={12} className="owner-menu w-[280px]"><h2 className="p-2 text-sm font-semibold">Notifications</h2><p className="px-2 pb-3 text-xs leading-5 text-[var(--owner-text-muted)]">Action confirmations appear while you work. A saved notification inbox is not available.</p><Link className="owner-menu-item" href="/activity"><FileClock size={16} />View property activity</Link></Popover.Content></Popover.Portal></Popover.Root>
      <OwnerMenu actions={[{ label: 'Profile & account', href: '/profile', icon: UserRound }, { label: 'Settings', href: '/settings', icon: Settings }, { label: 'Log out', icon: LogOut, destructive: true, onSelect: () => { void logout().finally(() => router.replace('/login')); } }]} trigger={<button type="button" className="owner-profile-trigger" aria-label="Open account menu"><span className="owner-avatar">{displayUser.avatarUrl ? <img src={displayUser.avatarUrl} alt="" /> : initials(displayUser.name)}</span><span className="owner-profile-copy"><span className="owner-profile-name">{displayName}</span><span className="owner-profile-role">{displayRole}</span></span><ChevronDown size={16} className="ml-2 text-[var(--owner-text-secondary)]" /></button>} />
    </header>{userError && <div role="alert" className="mb-3 rounded-lg bg-[var(--owner-danger-soft)] p-3 text-xs text-[var(--owner-danger)]">Your profile could not be refreshed. Please try again.</div>}<main id="owner-main" className="owner-main scrollbar-hidden">{children}</main></div>
  </div><IntelligenceExperience /></RealtimeProvider>;
}
