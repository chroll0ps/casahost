import { Search, X } from 'lucide-react';
import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  readonly label: string;
  readonly hint?: string;
  readonly error?: string;
  readonly leadingIcon?: ReactNode;
  readonly trailingAdornment?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ label, hint, error, id, leadingIcon, trailingAdornment, className = '', ...props }, ref) {
  const inputId = id ?? `input-${label.toLowerCase().replaceAll(' ', '-')}`;
  const descriptionId = `${inputId}-description`;
  return (
    <label className="grid gap-1.5 text-[11px] font-semibold text-[var(--ch-text)]" htmlFor={inputId}>
      {label}
      <span className="relative block">
        {leadingIcon && <span className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-[var(--ch-text-quiet)]">{leadingIcon}</span>}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={Boolean(error)}
          aria-describedby={hint || error ? descriptionId : undefined}
          className={`h-9 w-full rounded-[var(--ch-radius-control)] border bg-white px-3 text-xs font-normal text-[var(--ch-text)] outline-none transition placeholder:text-[var(--ch-text-quiet)] focus:border-[var(--ch-brand)] focus:shadow-[var(--ch-focus)] disabled:bg-[var(--ch-surface-subtle)] disabled:text-[var(--ch-text-quiet)] ${leadingIcon ? 'pl-10' : ''} ${trailingAdornment ? 'pr-10' : ''} ${error ? 'border-[var(--ch-danger)]' : 'border-[var(--ch-border-strong)]'} ${className}`}
          {...props}
        />
        {trailingAdornment && <span className="absolute right-2 top-1/2 z-10 -translate-y-1/2">{trailingAdornment}</span>}
      </span>
      {(hint || error) && <span id={descriptionId} className={`text-[10px] font-normal ${error ? 'text-[var(--ch-danger)]' : 'text-[var(--ch-text-secondary)]'}`}>{error ?? hint}</span>}
    </label>
  );
});

export interface SearchInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  readonly label?: string;
  readonly onClear?: () => void;
}

export function SearchInput({ label = 'Search', value, onClear, className = '', ...props }: SearchInputProps) {
  return (
    <label className={`relative block ${className}`}>
      <span className="sr-only">{label}</span>
      <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-[var(--ch-text-quiet)]" />
      <input
        type="search"
        value={value}
        aria-label={label}
        className="h-9 w-full rounded-[var(--ch-radius-control)] border border-[var(--ch-border)] bg-[var(--ch-surface-subtle)] px-9 text-[11px] text-[var(--ch-text)] outline-none transition placeholder:text-[var(--ch-text-quiet)] focus:border-[var(--ch-brand)] focus:bg-white focus:shadow-[var(--ch-focus)]"
        {...props}
      />
      {value && onClear && (
        <button type="button" aria-label="Clear search" onClick={onClear} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-[var(--ch-text-quiet)] hover:text-[var(--ch-text)] focus-visible:outline-none focus-visible:shadow-[var(--ch-focus)]">
          <X className="size-3" />
        </button>
      )}
    </label>
  );
}
