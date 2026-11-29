import { app, BrowserWindow } from 'electron';

import { registerIpcHandlers } from '../ipc/register-ipc-handlers';
import { getProductionRendererEntry, configureSessionSecurity, createMainWindow } from '../windows/main-window';
import { createUpdateCoordinator } from '../updater/update-coordinator';

export type DesktopRuntime = {
  readonly developmentServerUrl?: string;
  readonly rendererName: string;
};

export async function startDesktopApplication(runtime: DesktopRuntime): Promise<void> {
  await app.whenReady();
  configureSessionSecurity();

  const updateCoordinator = createUpdateCoordinator();
  const unregisterIpcHandlers = registerIpcHandlers({
    trustedRendererSource: {
      productionEntryPath: getProductionRendererEntry(runtime.rendererName),
      ...(runtime.developmentServerUrl
        ? { developmentServerUrl: runtime.developmentServerUrl }
        : {}),
    },
  });

  const openMainWindow = () =>
    createMainWindow({
      rendererName: runtime.rendererName,
      isPackaged: app.isPackaged,
      ...(runtime.developmentServerUrl
        ? { developmentServerUrl: runtime.developmentServerUrl }
        : {}),
    });

  openMainWindow();
  updateCoordinator.start();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      openMainWindow();
    }
  });

  app.once('will-quit', () => {
    updateCoordinator.stop();
    unregisterIpcHandlers();
  });
}

export function registerWindowAllClosedBehavior(): void {
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}

