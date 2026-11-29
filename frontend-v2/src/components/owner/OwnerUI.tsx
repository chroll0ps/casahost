'use client';

import React from 'react';
import { Check, CircleAlert, MapPin, MoreVertical, WifiOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CasahostLoadingScreen } from './CasahostLoadingScreen';

export const ownerSurface = 'rounded-[var(--owner-radius-md)] border border-[var(--owner-border)] bg-[var(--owner-surface)] shadow-[var(--owner-shadow-card)]';
export { OwnerButton, OwnerInput, OwnerMenu, OwnerToggle } from './OwnerPrimitives';

export const OwnerCard = React.forwardRef<HTMLElement, React.HTMLAttributes<HTMLElement>>(({ className, children, ...props }, ref) => (
  <section ref={ref} className={cn(ownerSurface, className)} {...props}>{children}</section>
));
OwnerCard.displayName = 'OwnerCard';

export function StatusDot({ status, label }: { status: string; label?: string }) {
  const online = ['online', 'active', 'occupied', 'available'].includes(status.toLowerCase());
  const error = ['error', 'critical', 'offline'].includes(status.toLowerCase());
  const textTone = online ? 'text-[var(--owner-success)]' : error ? 'text-[var(--owner-muted)]' : 'text-[var(--owner-warning)]';
  const dotTone = online ? 'bg-[var(--owner-success)]' : error ? 'bg-[var(--owner-text-muted)]' : 'bg-[var(--owner-warning)]';
  return (
    <span className={cn('inline-flex items-center gap-2 text-xs font-medium capitalize', textTone)}>
      <span className={cn('h-2 w-2 rounded-full', dotTone)} />
      {label ?? status}
    </span>
  );
}

export function OwnerState({ type, title, message, onRetry }: { type: 'loading' | 'empty' | 'error'; title: string; message?: string; onRetry?: () => void }) {
  if (type === 'loading') return <CasahostLoadingScreen />;
  return <div className="flex min-h-[260px] flex-col items-center justify-center rounded-[20px] border border-[var(--owner-border)] bg-[var(--owner-surface)] px-6 text-center shadow-[0_8px_30px_rgba(54,56,104,0.035)]">
    {type === 'error' ? <CircleAlert className="h-7 w-7 text-[var(--owner-danger)]" /> : <WifiOff className="h-7 w-7 text-[var(--owner-text-muted)]" />}
    <h2 className="mt-4 text-base font-semibold text-[var(--owner-text)]">{title}</h2>
    {message ? <p className="mt-2 max-w-md text-sm text-[var(--owner-text-muted)]">{message}</p> : null}
    {onRetry ? <button type="button" onClick={onRetry} className="mt-4 rounded-xl bg-[var(--owner-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--owner-primary-hover)]">Try again</button> : null}
  </div>;
}

export function StatValue({ value, label, icon: Icon, tone = 'indigo' }: { value: React.ReactNode; label: string; icon: React.ComponentType<{ className?: string }>; tone?: 'indigo' | 'green' | 'orange' | 'blue' }) {
  const tones = { indigo: 'bg-[var(--owner-primary-soft)] text-[var(--owner-primary)]', green: 'bg-[var(--owner-success-soft)] text-[var(--owner-success)]', orange: 'bg-[var(--owner-warning-soft)] text-[var(--owner-warning)]', blue: 'bg-[var(--owner-info-soft)] text-[var(--owner-info)]' };
  return <div className="flex items-center gap-3"><span className={cn('flex h-10 w-10 items-center justify-center rounded-2xl', tones[tone])}><Icon className="h-5 w-5" /></span><div><p className="text-xs text-[var(--owner-text-muted)]">{label}</p><p className="mt-0.5 text-xl font-semibold tracking-tight text-[var(--owner-text)]">{value}</p></div></div>;
}

export function Sparkline({ color = 'var(--owner-primary)', className }: { color?: string; className?: string }) {
  return <svg viewBox="0 0 120 36" aria-hidden="true" className={cn('h-9 w-28', className)} preserveAspectRatio="none"><path d="M1 27 C 13 22, 15 29, 25 22 S 38 25, 48 18 S 58 28, 68 20 S 80 14, 90 22 S 102 15, 119 10" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" /></svg>;
}

export function IconButton({ children, label, className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" aria-label={label} className={cn('flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--owner-border)] bg-[var(--owner-surface-secondary)] text-[var(--owner-text-muted)] hover:border-[var(--owner-accent-border)] hover:text-[var(--owner-primary)]', className)} {...props}>{children}</button>;
}

export function EmptyImage({ label = 'Image unavailable', className }: { label?: string; className?: string }) {
  return <div className={cn('flex items-center justify-center bg-[var(--owner-surface-secondary)] text-xs text-[var(--owner-text-muted)]', className)}>{label}</div>;
}

const roomTypeImages: Record<string, string> = {
  bedroom: '/images/scene-bedroom.png',
  living_room: '/images/room-living.png',
  kitchen: '/images/scene-neutral.png',
  bathroom: '/images/scene-relax.png',
  exterior: '/images/villa-malibu.png',
  other: '/images/scene-neutral.png',
};

export function RoomImage({ src, alt, roomType, className }: { src?: string; alt: string; roomType?: string; className?: string }) {
  return <img src={src || roomTypeImages[roomType ?? 'other'] || roomTypeImages.other} alt={alt} className={cn('h-full w-full object-cover', className)} />;
}

export function PropertyImage({ src, alt, className }: { src?: string; alt: string; className?: string }) {
  return <img src={src || '/images/villa-hero.png'} alt={alt} className={cn('h-full w-full object-cover', className)} />;
}

export function MoreButton() { return <IconButton label="More options"><MoreVertical className="h-4 w-4" /></IconButton>; }

export function SelectedCheck() { return <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--owner-primary)] text-white"><Check className="h-3.5 w-3.5" /></span>; }

export function Location({ value }: { value?: string }) { return value ? <span className="inline-flex items-center gap-1.5 text-xs text-[var(--owner-text-muted)]"><MapPin className="h-3.5 w-3.5 text-[var(--owner-primary)]" />{value}</span> : null; }
