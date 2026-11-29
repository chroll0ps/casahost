import type { CasahostDesktopApi } from '../shared/desktop-api';

declare global {
  interface Window {
    readonly casahostDesktop: CasahostDesktopApi;
  }
}

export {};

