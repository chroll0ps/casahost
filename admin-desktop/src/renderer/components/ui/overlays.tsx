import * as Dialog from '@radix-ui/react-dialog';
import { Check, ChevronDown, MoreHorizontal, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button, IconButton } from './button';

function useOutsideDismiss(
  open: boolean,
  containerRef: React.RefObject<HTMLElement | null>,
  onDismiss: () => void,
) {
  useEffect(() => {
    if (!open) return undefined;
    const handlePointer = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) onDismiss();
    };
    document.addEventListener('pointerdown', handlePointer);
    return () => document.removeEventListener('pointerdown', handlePointer);
  }, [containerRef, onDismiss, open]);
}

export interface TooltipProps { readonly label: string; readonly children: ReactNode }
export function Tooltip({ label, children }: TooltipProps) { const id = useId(); return <span className="group/tooltip relative inline-flex" aria-describedby={id}>{children}<span id={id} role="tooltip" className="pointer-events-none absolute bottom-[calc(100%+7px)] left-1/2 z-40 w-max max-w-44 -translate-x-1/2 rounded-md bg-[var(--ch-text)] px-2 py-1 text-[9px] font-medium text-white opacity-0 shadow-lg transition group-hover/tooltip:opacity-100 group-focus-within/tooltip:opacity-100">{label}</span></span>; }

export interface PopoverProps { readonly triggerLabel: string; readonly title: string; readonly children: ReactNode }
export function Popover({ triggerLabel, title, children }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const containerRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  useOutsideDismiss(open, containerRef, close);

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      window.setTimeout(() => panelRef.current?.focus(), 0);
    }
  };
  const handlePanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    }
  };

  return <span ref={containerRef} className="relative inline-block"><button ref={triggerRef} type="button" aria-haspopup="dialog" aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)} onKeyDown={handleTriggerKeyDown} className="inline-flex h-8 items-center justify-center rounded-[var(--ch-radius-control)] border border-[var(--ch-border-strong)] bg-white px-3 text-[11px] font-semibold text-[var(--ch-text)] transition hover:border-[var(--ch-brand)] hover:text-[var(--ch-brand)] focus-visible:outline-none focus-visible:shadow-[var(--ch-focus)]">{triggerLabel}</button>{open && <div ref={panelRef} id={id} tabIndex={-1} role="dialog" aria-label={title} onKeyDown={handlePanelKeyDown} className="absolute left-0 z-40 mt-2 w-60 rounded-[10px] border border-[var(--ch-border)] bg-white p-3 shadow-[var(--ch-shadow-overlay)] outline-none focus-visible:shadow-[var(--ch-focus)]"><div className="flex items-center justify-between gap-2"><h3 className="text-[11px] font-semibold">{title}</h3><IconButton label="Close popover" onClick={() => { setOpen(false); triggerRef.current?.focus(); }} className="size-7 border-0"><X className="size-3" /></IconButton></div><div className="mt-2 text-[10px] leading-4 text-[var(--ch-text-secondary)]">{children}</div></div>}</span>;
}

export interface DropdownItem { readonly id: string; readonly label: string; readonly selected?: boolean }
export interface DropdownMenuProps { readonly label: string; readonly items: readonly DropdownItem[]; readonly onSelect: (id: string) => void; readonly iconOnly?: boolean }
export function DropdownMenu({ label, items, onSelect, iconOnly = false }: DropdownMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const close = () => setOpen(false);
  useOutsideDismiss(open, containerRef, close);
  const openAndFocus = (index: number) => { setOpen(true); window.setTimeout(() => itemRefs.current[index]?.focus(), 0); };
  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openAndFocus(0); }
    if (event.key === 'ArrowUp') { event.preventDefault(); openAndFocus(items.length - 1); }
  };
  const handleItemKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const focusAt = (next: number) => itemRefs.current[(next + items.length) % items.length]?.focus();
    if (event.key === 'ArrowDown') { event.preventDefault(); focusAt(index + 1); }
    if (event.key === 'ArrowUp') { event.preventDefault(); focusAt(index - 1); }
    if (event.key === 'Home') { event.preventDefault(); focusAt(0); }
    if (event.key === 'End') { event.preventDefault(); focusAt(items.length - 1); }
    if (event.key === 'Escape') { event.preventDefault(); setOpen(false); triggerRef.current?.focus(); }
    if (event.key === 'Tab') setOpen(false);
  };
  return <div ref={containerRef} className="relative inline-block"><button ref={triggerRef} type="button" aria-label={iconOnly ? label : undefined} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)} onKeyDown={handleTriggerKeyDown} className={`${iconOnly ? 'grid size-8 place-items-center' : 'inline-flex h-8 items-center gap-2 px-3'} rounded-[var(--ch-radius-control)] border border-[var(--ch-border-strong)] bg-white text-[10px] font-semibold outline-none focus-visible:shadow-[var(--ch-focus)]`}>{iconOnly ? <MoreHorizontal className="size-4" /> : <>{label}<ChevronDown className={`size-3 transition ${open ? 'rotate-180' : ''}`} /></>}</button>{open && <div role="menu" aria-label={label} className="absolute right-0 z-40 mt-1.5 w-44 rounded-[10px] border border-[var(--ch-border)] bg-white p-1.5 shadow-[var(--ch-shadow-overlay)]">{items.map((item, index) => <button key={item.id} ref={(node) => { itemRefs.current[index] = node; }} type="button" role="menuitem" tabIndex={index === 0 ? 0 : -1} onKeyDown={(event) => handleItemKeyDown(event, index)} onClick={() => { onSelect(item.id); setOpen(false); triggerRef.current?.focus(); }} className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-[10px] hover:bg-[var(--ch-surface-subtle)] focus:bg-[var(--ch-brand-soft)] focus:outline-none">{item.label}{item.selected && <Check className="size-3 text-[var(--ch-brand)]" />}</button>)}</div>}</div>;
}

interface OverlayProps { readonly open: boolean; readonly onOpenChange: (open: boolean) => void; readonly title: string; readonly description: string; readonly children?: ReactNode }
export function Modal({ open, onOpenChange, title, description, children }: OverlayProps) { return <Dialog.Root open={open} onOpenChange={onOpenChange}><Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-60 bg-[#17191D]/35 data-[state=open]:animate-[fade-in_120ms_ease-out]" /><Dialog.Content className="fixed left-1/2 top-1/2 z-70 w-[min(440px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-[14px] border border-[var(--ch-border)] bg-white p-5 shadow-[var(--ch-shadow-overlay)] outline-none"><div className="flex items-start justify-between"><div><Dialog.Title className="text-sm font-semibold">{title}</Dialog.Title><Dialog.Description className="mt-1 text-[10px] leading-4 text-[var(--ch-text-secondary)]">{description}</Dialog.Description></div><Dialog.Close asChild><IconButton label="Close modal" className="size-8"><X className="size-3.5" /></IconButton></Dialog.Close></div>{children && <div className="mt-4">{children}</div>}<div className="mt-5 flex justify-end gap-2"><Dialog.Close asChild><Button size="sm">Cancel</Button></Dialog.Close><Dialog.Close asChild><Button size="sm" variant="primary">Acknowledge</Button></Dialog.Close></div></Dialog.Content></Dialog.Portal></Dialog.Root>; }
export function Drawer({ open, onOpenChange, title, description, children }: OverlayProps) { return <Dialog.Root open={open} onOpenChange={onOpenChange}><Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-60 bg-[#17191D]/25" /><Dialog.Content style={{ backgroundColor: '#fff' }} className="fixed inset-y-0 right-0 z-70 w-[min(380px,90vw)] overflow-y-auto border-l border-[var(--ch-border)] bg-white p-5 shadow-[var(--ch-shadow-overlay)] outline-none data-[state=open]:animate-[drawer-in_180ms_ease-out]"><div className="flex items-start justify-between"><div><Dialog.Title className="text-sm font-semibold">{title}</Dialog.Title><Dialog.Description className="mt-1 text-[10px] leading-4 text-[var(--ch-text-secondary)]">{description}</Dialog.Description></div><Dialog.Close asChild><IconButton label="Close drawer" className="size-8"><X className="size-3.5" /></IconButton></Dialog.Close></div><div className="mt-5">{children}</div></Dialog.Content></Dialog.Portal></Dialog.Root>; }
export function MoreMenu({ items, onSelect }: Omit<DropdownMenuProps, 'label'>) { return <DropdownMenu label="More" items={items} onSelect={onSelect} />; }
export function MoreIconMenu({ items, onSelect }: Omit<DropdownMenuProps, 'label'>) { return <DropdownMenu label="More actions" items={items} onSelect={onSelect} iconOnly />; }
