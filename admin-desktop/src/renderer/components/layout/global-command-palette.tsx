import * as Dialog from '@radix-ui/react-dialog';
import {
  Building2,
  Gauge,
  Home,
  Keyboard,
  Package,
  Search,
  Settings2,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router-dom';

import './global-command-palette.css';

type FlagshipCommand = {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  readonly group: 'Navigation' | 'Quick access';
  readonly path: string;
  readonly icon: LucideIcon;
  readonly keywords: readonly string[];
};

const commands: readonly FlagshipCommand[] = [
  { id: 'overview', label: 'Overview', detail: 'Executive operations dashboard', group: 'Navigation', path: '/admin/dashboard', icon: Gauge, keywords: ['dashboard', 'home', 'operations'] },
  { id: 'villas', label: 'Villas', detail: 'Properties and housings portfolio', group: 'Navigation', path: '/admin/housings', icon: Home, keywords: ['properties', 'houses', 'portfolio'] },
  { id: 'clients', label: 'Clients', detail: 'Client and VIP user directory', group: 'Navigation', path: '/admin/users', icon: Users, keywords: ['users', 'owners', 'directory'] },
  { id: 'devices', label: 'Devices', detail: 'Physical hardware fleet', group: 'Navigation', path: '/admin/devices', icon: Package, keywords: ['hardware', 'inventory', 'equipment'] },
  { id: 'device-inventory', label: 'Device Inventory', detail: 'Open the complete hardware inventory', group: 'Quick access', path: '/admin/devices', icon: Building2, keywords: ['asset', 'serial', 'gateway'] },
  { id: 'client-directory', label: 'Client Directory', detail: 'Find owners, guests, and administrators', group: 'Quick access', path: '/admin/users', icon: Users, keywords: ['vip', 'people', 'account'] },
  { id: 'permission-simulator', label: 'Permission Simulator', detail: 'Verify access policy outcomes', group: 'Quick access', path: '/admin/diagnostics/permission-simulator', icon: Settings2, keywords: ['diagnostics', 'policy', 'access'] },
] as const;

function isShortcut(event: globalThis.KeyboardEvent) {
  return event.key.toLocaleLowerCase() === 'k' && (event.ctrlKey || event.metaKey) && !event.altKey;
}

function searchableText(command: FlagshipCommand) {
  return [command.label, command.detail, command.group, ...command.keywords].join(' ').toLocaleLowerCase();
}

export interface GlobalCommandPaletteProps {
  readonly children: ReactNode;
}

export function GlobalCommandPalette({ children }: GlobalCommandPaletteProps) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  const filteredCommands = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return needle ? commands.filter((command) => searchableText(command).includes(needle)) : commands;
  }, [query]);

  const openPalette = useCallback(() => {
    const activeElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    restoreFocusRef.current = activeElement && activeElement !== document.body && activeElement !== document.documentElement
      ? activeElement
      : launcherRef.current;
    setQuery('');
    setActiveIndex(0);
    setOpen(true);
  }, []);

  const restoreFocus = useCallback(() => {
    window.setTimeout(() => {
      const target = restoreFocusRef.current;
      if (target?.isConnected) target.focus();
      else launcherRef.current?.focus();
    }, 0);
  }, []);

  const closePalette = useCallback(() => {
    setOpen(false);
    restoreFocus();
  }, [restoreFocus]);

  useEffect(() => {
    const onGlobalShortcut = (event: globalThis.KeyboardEvent) => {
      if (!isShortcut(event) || event.isComposing) return;
      event.preventDefault();
      if (open) closePalette();
      else openPalette();
    };
    document.addEventListener('keydown', onGlobalShortcut, true);
    return () => document.removeEventListener('keydown', onGlobalShortcut, true);
  }, [closePalette, open, openPalette]);

  const runCommand = useCallback((command: FlagshipCommand) => {
    closePalette();
    void navigate(command.path);
  }, [closePalette, navigate]);

  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (filteredCommands.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((current) => (current + 1) % filteredCommands.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((current) => (current - 1 + filteredCommands.length) % filteredCommands.length);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(filteredCommands.length - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const command = filteredCommands[activeIndex];
      if (command) runCommand(command);
    }
  };

  return (
    <>
      {children}
      <button ref={launcherRef} className="flagship-launcher" type="button" onClick={openPalette} aria-label="Open Flagship command panel">
        <Keyboard aria-hidden="true" size={14} />
        <span>Flagship</span>
        <kbd>Ctrl K</kbd>
      </button>
      <Dialog.Root open={open} onOpenChange={(nextOpen) => {
        if (nextOpen) setOpen(true);
        else closePalette();
      }}>
        <Dialog.Portal>
          <Dialog.Overlay className="flagship-overlay" />
          <Dialog.Content
            className="flagship-panel"
            aria-describedby="flagship-description"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              searchRef.current?.focus();
            }}
            onCloseAutoFocus={(event) => event.preventDefault()}
          >
            <header className="flagship-heading">
              <span className="flagship-mark"><Keyboard size={17} /></span>
              <div>
                <Dialog.Title>Flagship</Dialog.Title>
                <Dialog.Description id="flagship-description">Navigate anywhere in CASAHOST instantly.</Dialog.Description>
              </div>
              <Dialog.Close className="flagship-close" aria-label="Close Flagship command panel"><X size={16} /></Dialog.Close>
            </header>
            <label className="flagship-search">
              <Search size={16} aria-hidden="true" />
              <span className="sr-only">Search Flagship commands</span>
              <input
                ref={searchRef}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={onSearchKeyDown}
                placeholder="Search destinations and shortcuts…"
                role="combobox"
                aria-expanded="true"
                aria-controls="flagship-command-list"
                aria-activedescendant={filteredCommands[activeIndex] ? `flagship-command-${filteredCommands[activeIndex].id}` : undefined}
                autoComplete="off"
              />
              <kbd>ESC</kbd>
            </label>
            <div id="flagship-command-list" className="flagship-results" role="listbox" aria-label="Flagship commands">
              {(['Navigation', 'Quick access'] as const).map((group) => {
                const groupCommands = filteredCommands.filter((command) => command.group === group);
                if (groupCommands.length === 0) return null;
                return (
                  <section key={group} className="flagship-group" aria-label={group}>
                    <h2>{group}</h2>
                    {groupCommands.map((command) => {
                      const index = filteredCommands.indexOf(command);
                      const Icon = command.icon;
                      const active = index === activeIndex;
                      return (
                        <button
                          key={command.id}
                          id={`flagship-command-${command.id}`}
                          type="button"
                          role="option"
                          aria-selected={active}
                          className={active ? 'is-active' : undefined}
                          onPointerMove={() => setActiveIndex(index)}
                          onClick={() => runCommand(command)}
                        >
                          <span className="flagship-command-icon"><Icon size={16} /></span>
                          <span><strong>{command.label}</strong><small>{command.detail}</small></span>
                          <kbd>{index + 1}</kbd>
                        </button>
                      );
                    })}
                  </section>
                );
              })}
              {filteredCommands.length === 0 && (
                <div className="flagship-empty" role="status">
                  <Search size={22} />
                  <strong>No shortcut found</strong>
                  <span>Try “clients”, “inventory”, or “villas”.</span>
                </div>
              )}
            </div>
            <footer className="flagship-footer">
              <span><kbd>↑</kbd><kbd>↓</kbd> Move</span>
              <span><kbd>↵</kbd> Open</span>
              <span><kbd>Esc</kbd> Close</span>
            </footer>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
