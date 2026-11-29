import { registerWindowAllClosedBehavior, startDesktopApplication } from './app/lifecycle';

declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string | undefined;
declare const MAIN_WINDOW_VITE_NAME: string;

registerWindowAllClosedBehavior();

void startDesktopApplication({
  rendererName: MAIN_WINDOW_VITE_NAME,
  ...(MAIN_WINDOW_VITE_DEV_SERVER_URL
    ? { developmentServerUrl: MAIN_WINDOW_VITE_DEV_SERVER_URL }
    : {}),
});
