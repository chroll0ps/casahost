import path from 'node:path';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import { _electron as electron, expect, test } from '@playwright/test';

const projectRoot = path.resolve(process.cwd());
const artifactDirectory = path.join(projectRoot, 'artifacts');

test('renders the executive dashboard without viewport overflow', async () => {
  const userDataDirectory = await mkdtemp(path.join(os.tmpdir(), 'casahost-dashboard-e2e-'));
  const electronApp = await electron.launch({ args: [projectRoot, `--user-data-dir=${userDataDirectory}`] });

  try {
    await mkdir(artifactDirectory, { recursive: true });
    const window = await electronApp.firstWindow();
    await window.getByRole('button', { name: 'Continue in Demo Mode' }).click();
    await expect(window.getByRole('heading', { name: 'Executive Overview' })).toBeVisible();

    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1260, 833));
    await window.waitForTimeout(450);
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await window.screenshot({ path: path.join(artifactDirectory, 'phase6-dashboard-desktop.png') });

    await electronApp.evaluate(({ BrowserWindow }) => {
      const browserWindow = BrowserWindow.getAllWindows()[0];
      browserWindow?.setMinimumSize(320, 600);
      browserWindow?.setBounds({ x: 0, y: 0, width: 390, height: 844 });
    });
    await expect(window.getByRole('button', { name: 'Open navigation' })).toBeVisible();
    const contextOpener = window.getByRole('button', { name: 'Open operational context' });
    await contextOpener.click();
    await expect(window.getByRole('heading', { name: 'Upcoming Activations' })).toBeVisible();
    await expect(window.getByRole('heading', { name: 'Live Operations' })).toBeVisible();
    await expect(window.getByRole('heading', { name: 'System Health' })).toBeVisible();
    const closeContext = window.getByRole('button', { name: 'Close operational context' });
    const systemStatus = window.getByRole('button', { name: /View System Status/ });
    await expect(closeContext).toBeFocused();
    await window.keyboard.press('Shift+Tab');
    await expect(systemStatus).toBeFocused();
    await window.keyboard.press('Tab');
    await expect(closeContext).toBeFocused();
    await window.keyboard.press('Shift+Tab');
    await expect(systemStatus).toBeFocused();
    await window.screenshot({ path: path.join(artifactDirectory, 'phase6-dashboard-mobile-context.png'), clip: { x: 0, y: 0, width: 390, height: 844 } });
    await window.keyboard.press('Escape');
    await expect(contextOpener).toBeFocused();
    await window.waitForTimeout(250);
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await window.screenshot({ path: path.join(artifactDirectory, 'phase6-dashboard-mobile.png'), clip: { x: 0, y: 0, width: 390, height: 844 } });
  } finally {
    await electronApp.close();
    await rm(userDataDirectory, { recursive: true, force: true });
  }
});
