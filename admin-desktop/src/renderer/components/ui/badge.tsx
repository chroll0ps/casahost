import type { ReactNode } from 'react';

type BadgeTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info' | 'violet';
const tones: Record<BadgeTone, string> = {
  neutral: 'border-[var(--ch-border)] bg-[var(--ch-surface-subtle)] text-[var(--ch-text-secondary)]',
  brand: 'border-[#FFD8C3] bg-[var(--ch-brand-soft)] text-[var(--ch-brand)]',
  success: 'border-[#CDEFD9] bg-[#F0FBF4] text-[#178544]',
  warning: 'border-[#FDE4B0] bg-[#FFF9EC] text-[#B06B00]',
  danger: 'border-[#FDD3D3] bg-[#FFF5F5] text-[#C53030]',
  info: 'border-[#CFE0FF] bg-[#F2F7FF] text-[#2E65C5]',
  violet: 'border-[#DED7FF] bg-[#F7F5FF] text-[#6948DF]',
};
export interface BadgeProps { readonly children: ReactNode; readonly tone?: BadgeTone }
export function Badge({ children, tone = 'neutral' }: BadgeProps) { return <span className={`inline-flex h-5 items-center rounded-[5px] border px-2 text-[10px] font-semibold ${tones[tone]}`}>{children}</span>; }
export interface StatusBadgeProps extends BadgeProps { readonly pulse?: boolean }
export function StatusBadge({ children, tone = 'success', pulse = false }: StatusBadgeProps) { return <span className={`inline-flex h-5 items-center gap-1.5 rounded-full border px-2 text-[10px] font-medium ${tones[tone]}`}><span className={`size-1.5 rounded-full bg-current ${pulse ? 'animate-pulse' : ''}`} />{children}</span>; }
