'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';

export function OperationalPager({ page, totalPages, onPageChange, label }: { page: number; totalPages: number; onPageChange: (page: number) => void; label: string }) {
  const safeTotal = Math.max(1, totalPages);
  const safePage = Math.min(page, safeTotal - 1);
  return <nav className="flex items-center justify-between gap-3 border-t border-[var(--owner-border-subtle)] px-4 py-3" aria-label={`${label} pagination`}>
    <p className="text-[10px] font-medium text-[var(--owner-text-muted)]">Page <strong className="font-semibold text-[var(--owner-text-secondary)]">{safePage + 1}</strong> of {safeTotal}</p>
    <div className="flex items-center gap-1.5">
      <button type="button" aria-label={`Previous ${label} page`} disabled={safePage === 0} onClick={() => onPageChange(safePage - 1)} className="grid h-7 w-7 place-items-center rounded-lg border border-[var(--owner-border)] bg-[var(--owner-surface)] text-[var(--owner-text-secondary)] transition hover:border-[var(--owner-accent-border)] hover:text-[var(--owner-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--owner-primary)] disabled:cursor-not-allowed disabled:opacity-35"><ChevronLeft className="h-3.5 w-3.5" /></button>
      <span className="grid h-7 min-w-7 place-items-center rounded-lg bg-[var(--owner-primary)] px-2 text-[10px] font-semibold text-white" aria-current="page">{safePage + 1}</span>
      <button type="button" aria-label={`Next ${label} page`} disabled={safePage >= safeTotal - 1} onClick={() => onPageChange(safePage + 1)} className="grid h-7 w-7 place-items-center rounded-lg border border-[var(--owner-border)] bg-[var(--owner-surface)] text-[var(--owner-text-secondary)] transition hover:border-[var(--owner-accent-border)] hover:text-[var(--owner-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--owner-primary)] disabled:cursor-not-allowed disabled:opacity-35"><ChevronRight className="h-3.5 w-3.5" /></button>
    </div>
  </nav>;
}
