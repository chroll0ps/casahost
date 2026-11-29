'use client';

import React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, CornerDownLeft, Cpu, DoorOpen, House, Loader2, Plus, Search, Settings, Sparkles, Users, type LucideIcon } from 'lucide-react';
import { useOwnerProperty } from '@/hooks/useOwnerProperty';
import { useRoomsByProperty } from '@/hooks/useRooms';
import { useDevicesByProperty } from '@/hooks/useDevices';
import { useScenes } from '@/hooks/useScenes';
import { useAuthStore } from '@/lib/stores/useAuthStore';
import { canCreateSceneInUi } from '@/lib/auth/scene-permissions';
import { guestAccessApi } from '@/lib/guest-access/api';
import { ownerQuickNavigation, filterRecentNavigation } from './owner-navigation';

type Command = { id: string; label: string; href: string; group: string; icon: LucideIcon; detail?: string; propertyId?: string };

export function OwnerCommandPalette() {
  const [open, setOpen] = React.useState(false);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const previousFocus = React.useRef<HTMLElement | null>(null);
  const [shortcut, setShortcut] = React.useState('Ctrl K');
  const changeOpen = React.useCallback((next: boolean) => {
    if (next) previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpen(next);
  }, []);
  React.useEffect(() => {
    setShortcut(/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K');
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); changeOpen(!open); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, changeOpen]);
  return <Dialog.Root open={open} onOpenChange={changeOpen}><Dialog.Trigger asChild><button ref={trigger} type="button" className="owner-search-trigger" aria-label="Search workspace" aria-keyshortcuts="Control+k Meta+k"><Search size={18} strokeWidth={1.7} /><span>Search anything...</span><kbd className="owner-kbd">{shortcut}</kbd></button></Dialog.Trigger><Dialog.Portal><Dialog.Overlay className="owner-palette-overlay" /><Dialog.Content className="owner-palette" onCloseAutoFocus={(event) => { event.preventDefault(); const target = previousFocus.current; (target?.isConnected ? target : trigger.current)?.focus(); }}><Dialog.Title className="sr-only">Search your workspace</Dialog.Title><Dialog.Description className="sr-only">Navigate pages and find resources in your authorized property. Use arrow keys to select and Enter to open.</Dialog.Description>{open && <PaletteSearch onClose={() => changeOpen(false)} />}</Dialog.Content></Dialog.Portal></Dialog.Root>;
}

function PaletteSearch({ onClose }: { onClose: () => void }) {
  const { houses, selectedPropertyId, setSelectedPropertyId, user, isLoading, isError, refetch } = useOwnerProperty();
  const context = useAuthStore((state) => state.context);
  const [scope, setScope] = React.useState<string>();
  // The authenticated owner's property endpoint is authoritative; explicit DENY claims still suppress results.
  const denied = (capability: string, id: string) => context.permissions.some((claim) => claim.capability === capability && claim.effect === 'DENY' && (!claim.resourceId || claim.resourceId === id));
  const allowedHouses = isError ? [] : houses.filter((house) => !denied('canViewProperty', house.id));
  const propertyId = allowedHouses.find((house) => house.id === (scope ?? selectedPropertyId))?.id ?? allowedHouses[0]?.id ?? '';
  return <ScopedSearch key={`${user?.id ?? ''}:${context.tenantId}:${propertyId}`} propertyId={propertyId} propertyName={allowedHouses.find((house) => house.id === propertyId)?.name} houses={allowedHouses} loadingProperties={isLoading} propertyError={isError} retryProperties={() => { void refetch(); }} onScope={setScope} onNavigateProperty={setSelectedPropertyId} onClose={onClose} />;
}

function ScopedSearch({ propertyId, propertyName, houses, loadingProperties, propertyError, retryProperties, onScope, onNavigateProperty, onClose }: { propertyId: string; propertyName?: string; houses: ReturnType<typeof useOwnerProperty>['houses']; loadingProperties: boolean; propertyError: boolean; retryProperties: () => void; onScope: (id: string) => void; onNavigateProperty: (id: string) => void; onClose: () => void }) {
  const router = useRouter();
  const context = useAuthStore((state) => state.context);
  const userId = useAuthStore((state) => state.user?.id ?? '');
  const [query, setQuery] = React.useState('');
  const [active, setActive] = React.useState(0);
  const recentKey = `casahost-command-recents:${encodeURIComponent(userId)}:${encodeURIComponent(context.tenantId)}:${encodeURIComponent(propertyId)}`;
  const [recent, setRecent] = React.useState<string[]>(() => { try { return filterRecentNavigation(JSON.parse(localStorage.getItem(recentKey) ?? '[]')); } catch { return []; } });
  const denied = (capability: string, id: string) => context.permissions.some((claim) => claim.capability === capability && claim.effect === 'DENY' && (!claim.resourceId || claim.resourceId === id));
  const rooms = useRoomsByProperty(propertyId);
  const devices = useDevicesByProperty(propertyId);
  const scenes = useScenes({ propertyId }, { enabled: Boolean(propertyId) });
  const guestsAllowed = Boolean(propertyId) && !denied('canManageGuestAccess', propertyId);
  const guests = useQuery({ queryKey: ['guest-access', 'guests', propertyId, 'command-palette'], queryFn: () => guestAccessApi.guests(propertyId, { limit: 100 }), enabled: guestsAllowed });
  const q = query.trim().toLocaleLowerCase();
  const navigation: Command[] = ownerQuickNavigation.map((item) => ({ id: item.href, label: item.command, href: item.href, group: 'Quick navigation', icon: item.icon }));
  const actions: Command[] = [
    { id: 'appearance', label: 'Change theme & appearance', href: '/settings', group: 'Preferences', icon: Settings },
    { id: 'default-property', label: 'Change default property', href: '/settings', group: 'Preferences', icon: House },
    ...(propertyId ? [{ id: 'selected-property', label: 'Open selected property', href: `/properties/${encodeURIComponent(propertyId)}`, group: 'Actions', icon: House, detail: propertyName }] : []),
    ...(canCreateSceneInUi(context) && propertyId ? [{ id: 'create-scene', label: 'Create Scene', href: '/scenes/new', group: 'Actions', icon: Plus }] : []),
    ...(propertyId && !denied('canManageAutomation', propertyId) ? [{ id: 'create-automation', label: 'Create Automation', href: '/automations/new', group: 'Actions', icon: Plus }] : []),
    ...(guestsAllowed ? [{ id: 'create-access', label: 'Create Guest Access', href: '/access-passes/new', group: 'Actions', icon: Plus, propertyId }] : []),
  ];
  const resources: Command[] = q ? [
    ...houses.map((house) => ({ id: `property:${house.id}`, label: house.name, detail: house.address, href: `/properties/${encodeURIComponent(house.id)}`, group: 'Properties', icon: House })),
    ...(rooms.isError ? [] : rooms.data ?? []).filter((room) => room.houseId === propertyId && !denied('canViewRoom', room.id)).map((room) => ({ id: `room:${room.id}`, label: room.name, detail: propertyName, href: `/rooms/${encodeURIComponent(room.id)}`, group: 'Rooms', icon: DoorOpen })),
    ...(devices.isError ? [] : devices.data ?? []).filter((device) => (!device.propertyId || device.propertyId === propertyId) && device.permissions?.canView !== false && !denied('canViewDevice', device.id)).map((device) => ({ id: `device:${device.id}`, label: device.name, detail: propertyName, href: `/devices?device=${encodeURIComponent(device.id)}#device-control-${encodeURIComponent(device.id)}`, group: 'Devices', icon: Cpu })),
    ...(scenes.isError ? [] : scenes.data ?? []).filter((scene) => scene.propertyId === propertyId && !denied('canManageScene', scene.id)).map((scene) => ({ id: `scene:${scene.id}`, label: scene.name, detail: `${propertyName ?? ''} · Open scene to review and run`, href: `/scenes/${encodeURIComponent(scene.id)}`, group: 'Scenes', icon: Sparkles })),
    ...(guestsAllowed && !guests.isError ? guests.data ?? [] : []).filter((guest) => String(guest.propertyId) === propertyId).map((guest) => ({ id: `guest:${guest.id}`, label: guest.displayName, detail: propertyName, href: `/guests/${encodeURIComponent(String(guest.id))}`, group: 'Guests', icon: Users, propertyId })),
  ] : [];
  const matches = (item: Command) => `${item.label} ${item.detail ?? ''} ${item.group}`.toLocaleLowerCase().includes(q);
  const commands = q ? [...resources, ...navigation, ...actions].filter(matches).slice(0, 60) : [...recent.flatMap((href) => navigation.filter((item) => item.href === href).map((item) => ({ ...item, id: `recent:${item.id}`, group: 'Recent' }))), ...navigation, ...actions];
  const selectedIndex = Math.min(active, Math.max(0, commands.length - 1));
  const selected = commands[selectedIndex];
  const listId = React.useId();
  const input = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => { input.current?.focus(); }, []);
  React.useEffect(() => { document.getElementById(`${listId}-${selectedIndex}`)?.scrollIntoView?.({ block: 'nearest' }); }, [listId, selectedIndex]);
  function run(command: Command) {
    if (command.propertyId) onNavigateProperty(command.propertyId);
    if (ownerQuickNavigation.some((item) => item.href === command.href)) {
      const next = filterRecentNavigation([command.href, ...recent]);
      setRecent(next);
      try { localStorage.setItem(recentKey, JSON.stringify(next)); } catch { /* Navigation works when storage is unavailable. */ }
    }
    onClose();
    router.push(command.href);
  }
  const pending = loadingProperties || [rooms, devices, scenes, ...(guestsAllowed ? [guests] : [])].some((result) => result.isFetching);
  const failed = propertyError || [rooms, devices, scenes, ...(guestsAllowed ? [guests] : [])].some((result) => result.isError);
  return <><div className="owner-palette-search"><Search size={20} aria-hidden="true" /><input ref={input} value={query} onChange={(event) => { setQuery(event.target.value); setActive(0); }} onKeyDown={(event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setActive(commands.length ? (selectedIndex + (event.key === 'ArrowDown' ? 1 : -1) + commands.length) % commands.length : 0); }
    if (event.key === 'Enter' && selected) { event.preventDefault(); run(selected); }
  }} role="combobox" aria-label="Search commands and resources" aria-expanded="true" aria-controls={listId} aria-activedescendant={selected ? `${listId}-${selectedIndex}` : undefined} aria-autocomplete="list" placeholder="Search pages, properties, rooms, devices…" autoComplete="off" /><Dialog.Close className="owner-kbd" aria-label="Close search">Esc</Dialog.Close></div>
  <div className="owner-palette-scope"><span>Search within</span><select aria-label="Search property" value={propertyId} onChange={(event) => onScope(event.target.value)}>{!houses.length && <option value="">{loadingProperties ? 'Loading properties…' : 'No properties available'}</option>}{houses.map((house) => <option key={house.id} value={house.id}>{house.name}</option>)}</select></div>
  <div className="owner-palette-results" role="listbox" id={listId} aria-label="Search results">{commands.map((command, index) => <React.Fragment key={command.id}>{(index === 0 || commands[index - 1].group !== command.group) && <div className="owner-palette-group" role="presentation">{command.group}</div>}<div id={`${listId}-${index}`} role="option" aria-selected={index === selectedIndex} className="owner-palette-row" onPointerMove={() => setActive(index)} onMouseDown={(event) => event.preventDefault()} onClick={() => run(command)}><command.icon size={17} strokeWidth={1.7} aria-hidden="true" /><span className="min-w-0 flex-1"><span className="owner-palette-row-title truncate">{command.label}</span>{command.detail && <span className="owner-palette-row-detail truncate">{command.detail}</span>}</span>{index === selectedIndex && <CornerDownLeft size={14} aria-hidden="true" />}</div></React.Fragment>)}{commands.length === 0 && <div className="owner-palette-notice">{pending ? 'Searching your workspace…' : 'No matches found. Try another name or property.'}</div>}</div>
  <div aria-live="polite" className="px-4 text-[var(--owner-text-xs)] text-[var(--owner-text-muted)]">{pending && <span className="flex items-center gap-2 py-2"><Loader2 size={13} className="animate-spin" />Loading property resources…</span>}{failed && <p className="py-2">Some resources could not be loaded. Navigation is still available. <button type="button" className="text-[var(--owner-primary)] underline" onClick={() => { retryProperties(); if (propertyId) { void rooms.refetch(); void devices.refetch(); void scenes.refetch(); if (guestsAllowed) void guests.refetch(); } }}>Retry</button></p>}</div>
  <footer className="owner-palette-footer"><span className="inline-flex items-center gap-1"><ArrowUp size={12} /><ArrowDown size={12} /> Navigate</span><span className="inline-flex items-center gap-1"><CornerDownLeft size={12} /> Open</span><span className="ml-auto">Search opens resources; it never runs devices or scenes.</span></footer></>;
}
