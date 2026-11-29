'use client';

import { useEffect } from 'react';
import { Sparkles } from 'lucide-react';

export default function AssistantPage() {
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('casahost-open-intelligence'));
  }, []);
  return <section className="owner-card mx-auto flex max-w-3xl flex-col items-center justify-center gap-3 p-12 text-center"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-[var(--owner-primary-soft)] text-[var(--owner-primary)]"><Sparkles size={22} /></span><h1 className="text-xl font-semibold text-[var(--owner-text)]">CasaHost Intelligence</h1><p className="max-w-md text-sm text-[var(--owner-text-muted)]">Your command center is open in the lower-right corner. Keep it with you as you move through the Owner workspace.</p></section>;
}
