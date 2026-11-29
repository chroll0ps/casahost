import path from 'node:path';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import { _electron as electron, expect, test } from '@playwright/test';

const projectRoot = path.resolve(process.cwd());
const artifactDirectory = path.join(projectRoot, 'artifacts');

test('renders the responsive housings portfolio and accessible property context', async () => {
  test.setTimeout(60_000);
  const userDataDirectory = await mkdtemp(path.join(os.tmpdir(), 'casahost-portfolio-e2e-'));
  const electronApp = await electron.launch({ args: [projectRoot, `--user-data-dir=${userDataDirectory}`] });

  try {
    await mkdir(artifactDirectory, { recursive: true });
    const window = await electronApp.firstWindow();
    const failedFavicons: string[] = [];
    window.on('requestfailed', (request) => { if (request.url().includes('favicon')) failedFavicons.push(request.url()); });
    window.on('response', (response) => { if (response.url().includes('favicon') && response.status() >= 400) failedFavicons.push(`${response.status()} ${response.url()}`); });
    await window.getByRole('button', { name: 'Continue in Demo Mode' }).click();
    await window.getByRole('link', { name: 'Villas' }).click();
    await expect(window.getByRole('heading', { name: 'Villas / Housings' })).toBeVisible();

    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1260, 833));
    await window.waitForTimeout(500);
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await expect(window.getByLabel('Live property intelligence for Villa Oceanic')).toBeVisible();
    await window.screenshot({ path: path.join(artifactDirectory, 'phase7-housings-portfolio-desktop.png') });

    await electronApp.evaluate(({ BrowserWindow }) => {
      const browserWindow = BrowserWindow.getAllWindows()[0];
      browserWindow?.setMinimumSize(320, 600);
      browserWindow?.setBounds({ x: 0, y: 0, width: 390, height: 844 });
    });
    const navigationOpener = window.getByRole('button', { name: 'Open navigation' });
    await expect(navigationOpener).toBeVisible();
    await navigationOpener.click();
    const navigationDialog = window.getByRole('dialog', { name: 'Primary navigation menu' });
    const navigationClose = navigationDialog.getByRole('button', { name: 'Close navigation' });
    const navigationLast = navigationDialog.getByRole('button', { name: /Collapse/ });
    await expect(navigationClose).toBeFocused();
    await window.keyboard.press('Shift+Tab');
    await expect(navigationLast).toBeFocused();
    await window.keyboard.press('Tab');
    await expect(navigationClose).toBeFocused();
    await window.keyboard.press('Escape');
    await expect(navigationOpener).toHaveAttribute('aria-expanded', 'false');
    await expect(navigationOpener).toBeFocused();

    const filterOpener = window.getByRole('button', { name: 'Open portfolio filters' });
    await expect(filterOpener).toBeVisible();
    await filterOpener.click();
    const filterDialog = window.getByRole('dialog', { name: 'Portfolio filters' });
    const filterClose = filterDialog.getByRole('button', { name: 'Close portfolio filters' });
    const filterApply = filterDialog.getByRole('button', { name: 'Apply Filters' });
    await expect(filterClose).toBeFocused();
    await window.keyboard.press('Shift+Tab');
    await expect(filterApply).toBeFocused();
    await window.keyboard.press('Tab');
    await expect(filterClose).toBeFocused();
    await window.screenshot({ path: path.join(artifactDirectory, 'phase7-housings-portfolio-mobile-filters.png'), clip: { x: 0, y: 0, width: 390, height: 844 } });
    await filterDialog.getByLabel('Mobile filter by location').selectOption('Casablanca');
    await filterDialog.getByLabel('Mobile filter by owner').selectOption('Youssef Benkirane');
    await filterDialog.getByLabel('Mobile filter by status').selectOption('LIVE');
    await filterDialog.getByRole('checkbox', { name: 'Show properties with alerts only' }).check();
    await filterApply.click();
    await expect(filterOpener).toHaveAccessibleName('Open portfolio filters, 4 active');
    await expect(filterOpener).toBeFocused();
    await expect(window.getByRole('table').getByText('Villa Oceanic')).toBeAttached();

    await filterOpener.click();
    await window.keyboard.press('Escape');
    await expect(filterOpener).toHaveAttribute('aria-expanded', 'false');
    await expect(filterOpener).toBeFocused();

    const contextOpener = window.getByRole('button', { name: 'Open property operational context' });
    await contextOpener.click();
    const closeContext = window.getByRole('button', { name: 'Close property operational context' });
    const lastContextButton = window.getByRole('dialog', { name: 'Property operational context' }).getByRole('button', { name: 'View all' }).last();
    await expect(closeContext).toBeFocused();
    await expect(window.getByRole('heading', { name: 'Contract Status' })).toBeVisible();
    await expect(window.getByRole('heading', { name: 'Upcoming Maintenance' })).toBeVisible();
    await expect(window.getByRole('heading', { name: 'Recent Events' })).toBeVisible();
    await window.keyboard.press('Shift+Tab');
    await expect(lastContextButton).toBeFocused();
    await window.keyboard.press('Tab');
    await expect(closeContext).toBeFocused();
    await window.screenshot({ path: path.join(artifactDirectory, 'phase7-housings-portfolio-mobile-context.png'), clip: { x: 0, y: 0, width: 390, height: 844 } });
    await window.keyboard.press('Escape');
    await expect(contextOpener).toBeFocused();
    await window.waitForTimeout(250);
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await window.screenshot({ path: path.join(artifactDirectory, 'phase7-housings-portfolio-mobile.png'), clip: { x: 0, y: 0, width: 390, height: 844 } });
    expect(failedFavicons).toEqual([]);
  } finally {
    await electronApp.close();
    await rm(userDataDirectory, { recursive: true, force: true });
  }
});
