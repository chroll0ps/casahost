import path from 'node:path';
import { BrowserWindow, session } from 'electron';

import { isTrustedRendererUrl, type TrustedRendererSource } from '../security/trusted-renderer';

export type MainWindowRuntime = {
  readonly developmentServerUrl?: string;
  readonly rendererName: string;
  readonly isPackaged: boolean;
};

export function getProductionRendererEntry(rendererName: string): string {
  return path.join(__dirname, `../renderer/${rendererName}/index.html`);
}

export function createMainWindow(runtime: MainWindowRuntime): BrowserWindow {
  const productionEntryPath = getProductionRendererEntry(runtime.rendererName);
  const trustedRendererSource: TrustedRendererSource = {
    productionEntryPath,
    ...(runtime.developmentServerUrl
      ? { developmentServerUrl: runtime.developmentServerUrl }
      : {}),
  };

  const mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 320,
    minHeight: 600,
    backgroundColor: '#F7F8FA',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      navigateOnDragDrop: false,
      webviewTag: false,
      devTools: !runtime.isPackaged,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());
  mainWindow.webContents.on('will-navigate', (event, navigationUrl) => {
    if (!isTrustedRendererUrl(navigationUrl, trustedRendererSource)) {
      event.preventDefault();
    }
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());

  if (runtime.developmentServerUrl) {
    void mainWindow.loadURL(runtime.developmentServerUrl);
  } else {
    void mainWindow.loadFile(productionEntryPath);
  }

  return mainWindow;
}

export function configureSessionSecurity(): void {
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });
  session.defaultSession.on('will-download', (event) => event.preventDefault());
}
