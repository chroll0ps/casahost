import { useLocation } from 'react-router-dom';

import { CasahostWordmark } from './casahost-wordmark';

type FoundationPlaceholderProps = {
  readonly routeLabel: string;
};

export function FoundationPlaceholder({ routeLabel }: FoundationPlaceholderProps) {
  const { pathname } = useLocation();

  return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden bg-casahost-canvas px-6 py-12 text-casahost-ink">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-casahost-border to-transparent"
        aria-hidden="true"
      />

      <section className="relative w-full max-w-[34rem] border border-casahost-border bg-white shadow-foundation">
        <div className="absolute inset-y-0 left-0 w-1 bg-casahost-orange" aria-hidden="true" />

        <div className="px-8 py-7 sm:px-10 sm:py-9">
          <header className="flex flex-wrap items-center justify-between gap-4 border-b border-casahost-border pb-6">
            <CasahostWordmark />
            <span className="border border-[#FFD7C2] bg-casahost-orange-soft px-2 py-1 text-[0.625rem] font-semibold uppercase tracking-[0.14em] text-[#A83700]">
              Phase 0
            </span>
          </header>

          <div className="pt-9">
            <p className="mb-2 text-[0.6875rem] font-semibold uppercase tracking-[0.16em] text-casahost-orange">
              Renderer foundation
            </p>
            <h1 className="text-[1.625rem] font-semibold tracking-[-0.025em] text-casahost-ink">
              Desktop foundation ready
            </h1>
            <p className="mt-3 max-w-[27rem] text-sm leading-6 text-casahost-muted">
              Electron renderer, routing, Tailwind CSS, and server-state providers are available for
              implementation phases.
            </p>
          </div>

          <dl className="mt-8 grid gap-2 border-t border-casahost-border pt-5 text-xs sm:grid-cols-[6.5rem_1fr] sm:gap-x-4">
            <dt className="font-medium text-casahost-muted">Current route</dt>
            <dd className="min-w-0 break-all font-mono text-[0.6875rem] font-medium text-casahost-ink">
              {pathname}
            </dd>
            <dt className="mt-2 font-medium text-casahost-muted sm:mt-0">Route target</dt>
            <dd className="text-casahost-ink">{routeLabel}</dd>
          </dl>
        </div>

        <footer className="flex items-center justify-between gap-4 border-t border-casahost-border bg-[#FCFCFD] px-8 py-3 sm:px-10">
          <span className="text-[0.6875rem] text-casahost-muted">Development environment</span>
          <span className="inline-flex items-center gap-1.5 text-[0.6875rem] font-medium text-[#167A3D]">
            <span className="h-1.5 w-1.5 bg-casahost-success" aria-hidden="true" />
            Foundation active
          </span>
        </footer>
      </section>
    </main>
  );
}
