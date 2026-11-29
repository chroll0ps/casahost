'use client';

import React from 'react';
import { CasahostLogo } from '@/components/ui/CasahostLogo';

/** Shared owner-shell gate shown only while the authenticated workspace mounts. */
export function CasahostLoadingScreen({ fullViewport = false }: { fullViewport?: boolean }) {
  React.useEffect(() => {
    if (!fullViewport) return;

    // The App Router fallback is rendered inside the persistent owner shell.
    // Lock the document while that fallback is visible so no shell scrollbar or
    // background chrome can remain visible beside the transition overlay.
    document.documentElement.classList.add('casahost-route-loading');
    document.body.classList.add('casahost-route-loading');

    return () => {
      document.documentElement.classList.remove('casahost-route-loading');
      document.body.classList.remove('casahost-route-loading');
    };
  }, [fullViewport]);

  return (
    <div className={`casahost-loading-screen${fullViewport ? ' casahost-loading-screen--viewport' : ''}`} role="status" aria-live="polite" aria-label="Preparing your Casahost workspace">
      <div className="casahost-loading-mark" aria-hidden="true">
        <CasahostLogo showText={false} size={42} />
        <span className="casahost-loading-word">Casahost</span>
        <span className="casahost-loading-caret" />
      </div>
      <span className="sr-only">Preparing your Casahost workspace</span>
    </div>
  );
}
