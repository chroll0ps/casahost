import type { ButtonHTMLAttributes, ReactNode } from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger';
type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly leadingIcon?: ReactNode;
}

const variants: Record<ButtonVariant, string> = {
  primary: 'border-transparent bg-[linear-gradient(135deg,var(--ch-brand),var(--ch-brand-strong))] text-white hover:brightness-[0.97]',
  secondary: 'border-[var(--ch-border-strong)] bg-white text-[var(--ch-text)] hover:border-[var(--ch-brand)] hover:text-[var(--ch-brand)]',
  quiet: 'border-transparent bg-transparent text-[var(--ch-text-secondary)] hover:bg-[var(--ch-surface-subtle)] hover:text-[var(--ch-text)]',
  danger: 'border-[#FDD3D3] bg-[#FFF5F5] text-[var(--ch-danger)] hover:bg-[#FEECEC]',
};

export function Button({ variant = 'secondary', size = 'md', leadingIcon, className = '', children, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-[var(--ch-radius-control)] border font-semibold transition duration-150 focus-visible:outline-none focus-visible:shadow-[var(--ch-focus)] disabled:pointer-events-none disabled:opacity-45 ${size === 'sm' ? 'h-8 px-3 text-[11px]' : 'h-9 px-4 text-xs'} ${variants[variant]} ${className}`}
      {...props}
    >
      {leadingIcon}
      {children}
    </button>
  );
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly label: string;
  readonly children: ReactNode;
  readonly tone?: 'neutral' | 'brand';
}

export function IconButton({ label, children, tone = 'neutral', className = '', type = 'button', ...props }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`relative inline-flex size-9 items-center justify-center rounded-[var(--ch-radius-control)] border transition focus-visible:outline-none focus-visible:shadow-[var(--ch-focus)] disabled:pointer-events-none disabled:opacity-45 ${tone === 'brand' ? 'border-[#FFD8C3] bg-[var(--ch-brand-soft)] text-[var(--ch-brand)]' : 'border-[var(--ch-border)] bg-white text-[var(--ch-text-secondary)] hover:text-[var(--ch-text)]'} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
