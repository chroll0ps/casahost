import { ChevronLeft, Gauge, Home, Menu, Package, ShieldCheck, Users, X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { NavLink, useLocation } from 'react-router-dom';

import { CasahostWordmark } from '../casahost-wordmark';
import './sidebar.css';

const navItems = [
  { label: 'Overview', icon: Gauge, to: '/admin/dashboard' },
  { label: 'Villas', icon: Home, to: '/admin/housings' },
  { label: 'Clients', icon: Users, to: '/admin/users' },
  { label: 'Devices', icon: Package, to: '/admin/devices' },
  { label: 'Permissions', icon: ShieldCheck, to: '/admin/permissions' },
] as const;

function pathIsActive(pathname: string, label: (typeof navItems)[number]['label']) {
  if (label === 'Overview') return pathname === '/admin/dashboard';
  if (label === 'Villas') return pathname.startsWith('/admin/housings') || pathname.startsWith('/admin/rooms');
  if (label === 'Clients') return pathname.startsWith('/admin/users') && !pathname.includes('device-permissions');
  if (label === 'Devices') return pathname.startsWith('/admin/devices');
  return pathname.startsWith('/admin/permissions') || pathname.includes('device-permissions');
}

function trapFocus(event: KeyboardEvent<HTMLElement>, panel: HTMLElement | null) {
  if (event.key !== 'Tab' || !panel) return;
  const focusable = Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'));
  const first = focusable[0];
  const last = focusable.at(-1);
  if (!first || !last) return;
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

export interface SidebarProps {
  readonly activeItem: string;
  readonly collapsed: boolean;
  readonly onToggle: () => void;
}

export function Sidebar({ activeItem, collapsed, onToggle }: SidebarProps) {
  const { pathname } = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileViewport, setMobileViewport] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 900px)').matches);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const media = window.matchMedia('(max-width: 900px)');
    const update = (event: MediaQueryListEvent) => setMobileViewport(event.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    closeRef.current?.focus();
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setMobileOpen(false);
      window.setTimeout(() => triggerRef.current?.focus(), 0);
    };
    document.addEventListener('keydown', escape, true);
    return () => document.removeEventListener('keydown', escape, true);
  }, [mobileOpen]);

  const closeMobile = () => {
    setMobileOpen(false);
    window.setTimeout(() => triggerRef.current?.focus(), 0);
  };
  const hiddenOnMobile = mobileViewport && !mobileOpen;

  return (
    <>
      <button
        ref={triggerRef}
        className="shared-navigation-trigger"
        type="button"
        aria-label="Open primary navigation"
        aria-controls="casahost-primary-navigation"
        aria-expanded={mobileOpen}
        onClick={() => setMobileOpen(true)}
      >
        <Menu size={19} />
      </button>
      {mobileOpen && mobileViewport && <button className="shared-navigation-scrim" type="button" aria-label="Close primary navigation" onClick={closeMobile} />}
      <aside
        ref={panelRef}
        id="casahost-primary-navigation"
        className={`casahost-sidebar shared-navigation fixed inset-y-0 left-0 h-screen z-40 flex flex-col border-r border-[var(--ch-border)] bg-white transition-[width,transform] py-1 ${collapsed ? 'w-16' : 'w-[var(--ch-sidebar)]'} ${mobileOpen ? 'shared-navigation--open' : ''}`}
        aria-hidden={hiddenOnMobile || undefined}
        inert={hiddenOnMobile}
        role={mobileOpen && mobileViewport ? 'dialog' : undefined}
        aria-modal={mobileOpen && mobileViewport ? 'true' : undefined}
        aria-label={mobileOpen && mobileViewport ? 'Primary navigation menu' : undefined}
        onKeyDown={(event) => trapFocus(event, panelRef.current)}
      >
        <div className={`shared-navigation__brand flex h-14 items-center justify-center border-b border-[var(--ch-border)]/60 ${collapsed ? 'px-1' : 'px-3'}`}>
          {collapsed ? (
            <div className="flex items-center justify-center size-9 rounded-xl bg-gradient-to-br from-[#FF6A00] to-[#FF5A0A] shadow-[0_4px_12px_rgba(255,90,10,0.25)] text-white font-bold text-xs" aria-label="Casahost">
              CH
            </div>
          ) : (
            <CasahostWordmark size="md" />
          )}
          <button ref={closeRef} className="shared-navigation__close" type="button" aria-label="Close primary navigation" onClick={closeMobile} tabIndex={hiddenOnMobile ? -1 : undefined}>
            <X size={18} />
          </button>
        </div>
        <nav aria-label="Primary navigation" className="casahost-sidebar__nav flex-1 flex flex-col justify-start space-y-1 p-2">
          {navItems.map(({ label, icon: Icon, to }) => {
            const active = pathIsActive(pathname, label) || (pathname === '' && label === activeItem);
            return (
              <NavLink
                key={label}
                to={to}
                title={label}
                aria-label={label}
                aria-current={active ? 'page' : undefined}
                tabIndex={hiddenOnMobile ? -1 : undefined}
                onClick={() => setMobileOpen(false)}
                className={`group relative flex h-10 w-full items-center overflow-hidden rounded-xl border text-left text-[11px] font-semibold no-underline transition-all duration-200 focus-visible:outline-none focus-visible:shadow-[var(--ch-focus)] ${collapsed ? 'justify-center px-0' : 'gap-2 px-2.5'} ${active ? 'border-[#FFD8C3] bg-gradient-to-r from-[#FFF4ED] via-[#FFF9F5] to-white text-[#FF5A0A] shadow-[0_2px_8px_rgba(255,90,10,0.08)]' : 'border-transparent text-[var(--ch-text)] hover:bg-gradient-to-r hover:from-[#FAFAFA] hover:to-white hover:text-[#FF5A0A]'}`}
              >
                <span className={`w-1 rounded-full transition-all duration-200 ${active ? 'h-5 bg-[#FF5A0A] shadow-[0_0_8px_rgba(255,90,10,0.6)]' : 'h-0 bg-[#FF5A0A] group-hover:h-3 group-hover:opacity-70'}`} />
                <Icon className="size-4 shrink-0 transition-transform duration-200 group-hover:scale-110" strokeWidth={1.8} />
                {!collapsed && <span className="tracking-[-0.01em]">{label}</span>}
              </NavLink>
            );
          })}
        </nav>
        <div className="p-2 border-t border-[var(--ch-border)]/60">
          <button
            type="button"
            onClick={onToggle}
            aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
            tabIndex={hiddenOnMobile ? -1 : undefined}
            className={`shared-navigation__collapse flex h-9 w-full items-center rounded-xl text-[10px] font-medium text-[var(--ch-text-secondary)] hover:bg-[var(--ch-surface-subtle)] hover:text-[var(--ch-text)] focus-visible:outline-none focus-visible:shadow-[var(--ch-focus)] transition-colors ${collapsed ? 'justify-center' : 'gap-2 px-3'}`}
          >
            <ChevronLeft className={`size-4 transition-transform duration-200 ${collapsed ? 'rotate-180' : ''}`} />
            {!collapsed && <span>Collapse</span>}
          </button>
        </div>
      </aside>
    </>
  );
}
