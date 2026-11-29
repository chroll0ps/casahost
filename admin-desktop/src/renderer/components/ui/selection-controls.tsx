import type { InputHTMLAttributes } from 'react';

interface ChoiceProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> { readonly label: string }

export function Checkbox({ label, ...props }: ChoiceProps) {
  return <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] font-medium text-[var(--ch-text)]"><input type="checkbox" className="size-4 rounded border-[var(--ch-border-strong)] accent-[var(--ch-brand)] focus-visible:outline-none focus-visible:shadow-[var(--ch-focus)]" {...props} />{label}</label>;
}

export function Radio({ label, ...props }: ChoiceProps) {
  return <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] font-medium text-[var(--ch-text)]"><input type="radio" className="size-4 border-[var(--ch-border-strong)] accent-[var(--ch-brand)] focus-visible:outline-none focus-visible:shadow-[var(--ch-focus)]" {...props} />{label}</label>;
}

export interface SwitchProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> { readonly label: string; readonly description?: string }

export function Switch({ label, description, ...props }: SwitchProps) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2.5">
      <input type="checkbox" role="switch" className="peer sr-only" {...props} />
      <span aria-hidden="true" className="relative h-5 w-9 rounded-full bg-[#D5D9E0] transition peer-checked:bg-[var(--ch-brand)] peer-focus-visible:shadow-[var(--ch-focus)] peer-disabled:opacity-45 after:absolute after:left-0.5 after:top-0.5 after:size-4 after:rounded-full after:bg-white after:shadow-sm after:transition peer-checked:after:translate-x-4" />
      <span className="grid"><span className="text-[11px] font-semibold text-[var(--ch-text)]">{label}</span>{description && <span className="text-[10px] text-[var(--ch-text-secondary)]">{description}</span>}</span>
    </label>
  );
}
