import path from 'node:path';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import { _electron as electron, expect, test } from '@playwright/test';

const projectRoot = path.resolve(process.cwd());

test('launches the packaged renderer with Node.js isolated', async () => {
  const userDataDirectory = await mkdtemp(path.join(os.tmpdir(), 'casahost-electron-e2e-'));
  const electronApp = await electron.launch({
    args: [
      projectRoot,
      `--user-data-dir=${userDataDirectory}`,
    ],
  });

  try {
    const browserWindow = await electronApp.firstWindow();
    await expect(
      browserWindow.getByRole('heading', { name: 'Admin Login' }),
    ).toBeVisible();
    await expect(browserWindow.getByRole('button', { name: 'Sign In' })).toBeVisible();

    const rendererProcessType = await browserWindow.evaluate(
      () => typeof (globalThis as typeof globalThis & { process?: unknown }).process,
    );
    expect(rendererProcessType).toBe('undefined');

    const securityPreferences = await electronApp.evaluate(({ BrowserWindow }) => {
      const applicationWindow = BrowserWindow.getAllWindows()[0];
      if (!applicationWindow) {
        throw new Error('Application window was not created.');
      }
      const webContentsWithDiagnostics = applicationWindow.webContents as unknown as {
        getLastWebPreferences: () => {
          contextIsolation?: boolean;
          nodeIntegration?: boolean;
          sandbox?: boolean;
        };
      };
      const preferences = webContentsWithDiagnostics.getLastWebPreferences();
      return {
        contextIsolation: preferences.contextIsolation,
        nodeIntegration: preferences.nodeIntegration,
        sandbox: preferences.sandbox,
      };
    });
    expect(securityPreferences).toEqual({
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    });

    const bridgeShape = await browserWindow.evaluate(() => ({
      namespaces: Object.keys(window.casahostDesktop).sort(),
      appMethods: Object.keys(window.casahostDesktop.app),
      authMethods: Object.keys(window.casahostDesktop.auth).sort(),
      fileMethods: Object.keys(window.casahostDesktop.files),
      notificationMethods: Object.keys(window.casahostDesktop.notifications),
      ipcRendererType: typeof (globalThis as typeof globalThis & { ipcRenderer?: unknown })
        .ipcRenderer,
    }));
    expect(bridgeShape).toEqual({
      namespaces: ['app', 'auth', 'files', 'notifications'],
      appMethods: ['getVersion'],
      authMethods: ['clearSecureCredential', 'getSecureCredential', 'saveSecureCredential'],
      fileMethods: ['saveReport'],
      notificationMethods: ['show'],
      ipcRendererType: 'undefined',
    });

    await expect(browserWindow.evaluate(() => window.casahostDesktop.app.getVersion())).resolves.toBe(
      '0.1.0',
    );
    await browserWindow.evaluate(() =>
      window.casahostDesktop.auth.saveSecureCredential('e2e-opaque-credential'),
    );
    await expect(
      browserWindow.evaluate(() => window.casahostDesktop.auth.getSecureCredential()),
    ).resolves.toBe('e2e-opaque-credential');
    await browserWindow.evaluate(() => window.casahostDesktop.auth.clearSecureCredential());
    await expect(
      browserWindow.evaluate(() => window.casahostDesktop.auth.getSecureCredential()),
    ).resolves.toBeNull();

    const reportPath = path.join(userDataDirectory, 'operations-report.txt');
    await electronApp.evaluate(
      ({ dialog }, selectedPath) => {
        dialog.showSaveDialog = () =>
          Promise.resolve({ canceled: false, filePath: selectedPath });
      },
      reportPath,
    );
    await expect(
      browserWindow.evaluate(() =>
        window.casahostDesktop.files.saveReport({
          suggestedName: 'operations-report',
          content: 'CASAHOST operational report',
          mimeType: 'text/plain',
        }),
      ),
    ).resolves.toEqual({ status: 'saved', fileName: 'operations-report.txt' });
    await expect(readFile(reportPath, 'utf8')).resolves.toBe('CASAHOST operational report');

    await browserWindow.evaluate(() => window.open('https://example.com', '_blank'));
    expect(electronApp.windows()).toHaveLength(1);
  } finally {
    await electronApp.close();
    await rm(userDataDirectory, { recursive: true, force: true });
  }
});
