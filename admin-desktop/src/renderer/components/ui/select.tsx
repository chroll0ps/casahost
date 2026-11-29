import { ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type SelectHTMLAttributes } from 'react';

export interface SelectOption { readonly value: string; readonly label: string }
export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> { readonly label: string; readonly options: readonly SelectOption[] }

export function Select({ label, options, id, className = '', ...props }: SelectProps) {
  const selectId = id ?? `select-${label.toLowerCase().replaceAll(' ', '-')}`;
  return (
    <label className="grid gap-1.5 text-[11px] font-semibold text-[var(--ch-text)]" htmlFor={selectId}>
      {label}
      <span className="relative">
        <select id={selectId} className={`h-9 w-full appearance-none rounded-[var(--ch-radius-control)] border border-[var(--ch-border-strong)] bg-white px-3 pr-8 text-xs font-normal text-[var(--ch-text)] outline-none focus:border-[var(--ch-brand)] focus:shadow-[var(--ch-focus)] ${className}`} {...props}>
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 size-3.5 -translate-y-1/2 text-[var(--ch-text-secondary)]" />
      </span>
    </label>
  );
}

export interface MultiSelectProps { readonly label: string; readonly options: readonly SelectOption[]; readonly selected: readonly string[]; readonly onChange: (value: string[]) => void }

export function MultiSelect({ label, options, selected, onChange }: MultiSelectProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const firstOptionRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const dismiss = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      window.setTimeout(() => firstOptionRef.current?.focus(), 0);
    }
  };
  const handlePanelKeyDown = (event: KeyboardEvent<HTMLFieldSetElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button ref={triggerRef} type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)} onKeyDown={handleTriggerKeyDown} className="flex h-9 w-full items-center justify-between rounded-[var(--ch-radius-control)] border border-[var(--ch-border-strong)] bg-white px-3 text-xs text-[var(--ch-text)] outline-none focus-visible:border-[var(--ch-brand)] focus-visible:shadow-[var(--ch-focus)]">
        <span>{selected.length ? `${selected.length} selected` : label}</span><ChevronDown className={`size-3.5 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <fieldset id={id} onKeyDown={handlePanelKeyDown} className="absolute left-0 z-40 mt-1.5 min-w-full rounded-[10px] border border-[var(--ch-border)] bg-white p-2 shadow-[var(--ch-shadow-overlay)]">
        <legend className="sr-only">{label}</legend>
        {options.map((option, index) => (
          <label key={option.value} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[11px] hover:bg-[var(--ch-surface-subtle)]">
            <input ref={index === 0 ? firstOptionRef : undefined} type="checkbox" checked={selected.includes(option.value)} onChange={() => onChange(selected.includes(option.value) ? selected.filter((item) => item !== option.value) : [...selected, option.value])} className="accent-[var(--ch-brand)]" />
            {option.label}
          </label>
        ))}
      </fieldset>}
    </div>
  );
}
