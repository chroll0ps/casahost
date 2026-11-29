import path from 'node:path';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import { _electron as electron, expect, test } from '@playwright/test';

const projectRoot = path.resolve(process.cwd());
const artifactDirectory = path.join(projectRoot, 'artifacts');

test('renders responsive property details, equipment traceability and focus-managed context', async () => {
  test.setTimeout(75_000);
  const userDataDirectory = await mkdtemp(path.join(os.tmpdir(), 'casahost-property-e2e-'));
  const electronApp = await electron.launch({ args: [projectRoot, `--user-data-dir=${userDataDirectory}`] });

  try {
    await mkdir(artifactDirectory, { recursive: true });
    const window = await electronApp.firstWindow();
    await window.getByRole('button', { name: 'Continue in Demo Mode' }).click();
    await window.getByRole('link', { name: 'Villas' }).click();
    await window.getByRole('button', { name: 'Actions for Villa Oceanic' }).click();
    await window.getByRole('menuitem', { name: 'View property' }).click();
    await expect(window.getByRole('heading', { name: 'Villa Oceanic' })).toBeVisible();

    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1260, 833));
    await window.waitForTimeout(500);
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await expect(window.getByRole('img', { name: /Villa Oceanic energy usage.*Mon: this week 16 kWh, last week 29 kWh/ })).toBeVisible();
    await window.screenshot({ path: path.join(artifactDirectory, 'phase8-property-details-desktop.png') });

    await window.getByRole('tab', { name: 'Rooms' }).click();
    const equipmentTable = window.getByRole('table', { name: 'Installed equipment table' });
    await expect(equipmentTable).toContainText('Master Suite AC');
    await expect(equipmentTable).toContainText('READ ONLY');
    await expect(equipmentTable).toContainText('DENIED');
    await equipmentTable.getByText('Details').first().click();
    await expect(equipmentTable).toContainText('Serial AC-0001');
    await window.screenshot({ path: path.join(artifactDirectory, 'phase8-property-details-installed-equipment.png') });

    await electronApp.evaluate(({ BrowserWindow }) => {
      const browserWindow = BrowserWindow.getAllWindows()[0];
      browserWindow?.setMinimumSize(320, 600);
      browserWindow?.setBounds({ x: 0, y: 0, width: 390, height: 844 });
    });
    await window.waitForTimeout(350);
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await window.getByRole('tab', { name: 'Overview' }).click();
    await window.screenshot({ path: path.join(artifactDirectory, 'phase8-property-details-mobile.png'), clip: { x: 0, y: 0, width: 390, height: 844 } });

    const contextOpener = window.getByRole('button', { name: 'Open property operational context' });
    await contextOpener.click();
    const context = window.getByRole('dialog', { name: 'Property operational context' });
    const close = context.getByRole('button', { name: 'Close property operational context' });
    const last = context.getByRole('button', { name: /View Readiness Report/ });
    await expect(close).toBeFocused();
    await window.keyboard.press('Shift+Tab');
    await expect(last).toBeFocused();
    await window.keyboard.press('Tab');
    await expect(close).toBeFocused();
    await expect(context).toContainText('Youssef Benkirane');
    await window.screenshot({ path: path.join(artifactDirectory, 'phase8-property-details-mobile-context.png'), clip: { x: 0, y: 0, width: 390, height: 844 } });
    await window.keyboard.press('Escape');
    await expect(contextOpener).toBeFocused();

    const navigationOpener = window.getByRole('button', { name: 'Open navigation' });
    await navigationOpener.click();
    const navigation = window.getByRole('dialog', { name: 'Primary navigation menu' });
    const navigationClose = navigation.getByRole('button', { name: 'Close navigation' });
    const navigationLast = navigation.getByRole('button', { name: /Collapse/ });
    await expect(navigationClose).toBeFocused();
    await window.keyboard.press('Shift+Tab');
    await expect(navigationLast).toBeFocused();
    await window.keyboard.press('Escape');
    await expect(navigationOpener).toBeFocused();
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  } finally {
    await electronApp.close();
    await rm(userDataDirectory, { recursive: true, force: true });
  }
});
