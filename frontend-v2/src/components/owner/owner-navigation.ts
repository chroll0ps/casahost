import { CalendarClock, Cpu, DoorOpen, FileClock, GitBranch, Home, KeyRound, LayoutGrid, Settings, ShieldCheck, Sparkles, UserRound, Users } from 'lucide-react';

/** Only existing Owner routes. Resource IDs are never stored in recent commands. */
export const ownerNavigation = [
  { label: 'Home', command: 'Go to Dashboard', href: '/dashboard', icon: Home },
  { label: 'Properties', command: 'Go to Properties', href: '/properties', icon: LayoutGrid },
  { label: 'Rooms', command: 'Go to Rooms', href: '/rooms', icon: DoorOpen },
  { label: 'Devices', command: 'Go to Devices', href: '/devices', icon: Cpu },
  { label: 'Scenes', command: 'Go to Scenes', href: '/scenes', icon: Sparkles },
  { label: 'Guests', command: 'Go to Guests & Access', href: '/guests', icon: Users },
  { label: 'Access passes', command: 'Go to Access passes', href: '/access-passes', icon: KeyRound },
  { label: 'Schedules', command: 'Go to Schedules', href: '/schedules', icon: CalendarClock },
  { label: 'Suggestions', command: 'Go to Smart Suggestions', href: '/recommendations', icon: Sparkles },
  { label: 'Intelligence', command: 'Open CasaHost Intelligence', href: '/assistant', icon: Sparkles },
  { label: 'Automations', command: 'Go to Automations', href: '/automations', icon: GitBranch },
  { label: 'Activity', command: 'Go to Activity', href: '/activity', icon: FileClock },
  { label: 'Settings', command: 'Go to Settings', href: '/settings', icon: Settings },
] as const;

export const ownerQuickNavigation = [...ownerNavigation, { label: 'Profile', command: 'Go to Profile', href: '/profile', icon: UserRound }, { label: 'Security & Sessions', command: 'Go to Security & Sessions', href: '/security', icon: ShieldCheck }, { label: 'Access history', command: 'Go to Access history', href: '/access-history', icon: FileClock }];

export function filterRecentNavigation(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((href): href is string => typeof href === 'string' && ownerQuickNavigation.some((item) => item.href === href)))].slice(0, 4);
}
