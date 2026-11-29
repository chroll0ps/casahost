'use client';

import React from 'react';
import Link from 'next/link';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Switch from '@radix-ui/react-switch';
import { Loader2, MoreHorizontal } from 'lucide-react';
import { cn } from '@/lib/utils';

export const ownerInputClass = 'owner-input';
export function OwnerInput({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(ownerInputClass, className)} {...props} />;
}
export function OwnerButton({ variant = 'primary', loading = false, className, children, disabled, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; loading?: boolean }) {
  return <button type="button" className={cn('owner-button', `owner-button-${variant}`, className)} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>{loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{children}</button>;
}
export const OwnerToggle = React.forwardRef<React.ElementRef<typeof Switch.Root>, React.ComponentPropsWithoutRef<typeof Switch.Root>>(({ className, ...props }, ref) => (
  <Switch.Root ref={ref} className={cn('owner-toggle', className)} {...props}><Switch.Thumb className="owner-toggle-thumb" /></Switch.Root>
));
OwnerToggle.displayName = 'OwnerToggle';

export type OwnerMenuAction = { label: string; icon?: React.ComponentType<{ className?: string }>; href?: string; onSelect?: () => void; destructive?: boolean; disabled?: boolean };
export function OwnerMenu({ actions, label = 'More options', trigger }: { actions: OwnerMenuAction[]; label?: string; trigger?: React.ReactElement }) {
  return <DropdownMenu.Root><DropdownMenu.Trigger asChild>{trigger ?? <button type="button" className="owner-icon-button" aria-label={label}><MoreHorizontal size={17} /></button>}</DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content className="owner-menu" align="end" sideOffset={8} collisionPadding={12}>{actions.map((action) => {
    const Icon = action.icon;
    const content = <>{Icon && <Icon className="h-4 w-4" />}<span>{action.label}</span></>;
    const className = cn('owner-menu-item', action.destructive && 'owner-menu-destructive');
    return action.href ? <DropdownMenu.Item key={action.label} asChild disabled={action.disabled} className={className}><Link href={action.href}>{content}</Link></DropdownMenu.Item> : <DropdownMenu.Item key={action.label} disabled={action.disabled} onSelect={action.onSelect} className={className}>{content}</DropdownMenu.Item>;
  })}</DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>;
}
