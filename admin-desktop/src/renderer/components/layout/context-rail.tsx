import type { ReactNode } from 'react';
export interface ContextRailProps { readonly title: string; readonly children: ReactNode }
export function ContextRail({ title, children }: ContextRailProps) { return <aside aria-label={title} className="border-l border-[var(--ch-border)] bg-white p-4 max-[900px]:hidden"><h2 className="text-[11px] font-semibold text-[var(--ch-text)]">{title}</h2><div className="mt-4 space-y-4">{children}</div></aside>; }
