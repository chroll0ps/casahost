import path from 'node:path';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import { _electron as electron, expect, test } from '@playwright/test';

const projectRoot = path.resolve(process.cwd());
const artifactDirectory = path.join(projectRoot, 'artifacts');

test('renders the room configurator, saves defaults, allocates physical inventory and manages mobile drawers', async () => {
  test.setTimeout(120_000);
  const userDataDirectory = await mkdtemp(path.join(os.tmpdir(), 'casahost-room-e2e-'));
  const electronApp = await electron.launch({ args: [projectRoot, `--user-data-dir=${userDataDirectory}`] });
  try {
    await mkdir(artifactDirectory, { recursive: true });
    const window = await electronApp.firstWindow();
    const consoleErrors: string[] = []; const failedRequests: string[] = [];
    window.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });
    window.on('requestfailed', (request) => failedRequests.push(`${request.url()} ${request.failure()?.errorText ?? ''}`));
    await window.getByRole('button', { name: 'Continue in Demo Mode' }).click();
    await expect(window.getByRole('heading', { name: 'Executive Overview' })).toBeVisible();
    await window.evaluate(() => { document.location.hash = '#/admin/rooms/room-master-suite'; });
    await expect(window.getByRole('heading', { name: 'Master Suite' })).toBeVisible();

    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1261, 834));
    await window.waitForTimeout(500);
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await expect(window.getByRole('complementary', { name: 'Room directory' })).toContainText('Grand Salon');
    await expect(window.getByRole('complementary', { name: 'Room summary and save controls' })).toContainText('12 Active');
    await window.screenshot({ path: path.join(artifactDirectory, 'phase11-room-configurator-desktop.png') });

    await electronApp.evaluate(({ BrowserWindow }) => {
      const browserWindow = BrowserWindow.getAllWindows()[0];
      browserWindow?.setMinimumSize(320, 600);
      browserWindow?.setBounds({ x: 0, y: 0, width: 768, height: 900 });
    });
    await window.waitForTimeout(300);
    expect(await window.locator('#room-mobile-navigation').evaluate((element) => getComputedStyle(element).visibility)).toBe('hidden');
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await window.screenshot({ path: path.join(artifactDirectory, 'phase11-room-configurator-tablet.png') });
    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setBounds({ x: 0, y: 0, width: 1261, height: 834 }));
    await window.waitForTimeout(300);

    const temperature = window.getByLabel('Temperature');
    await temperature.fill('40'); await temperature.press('Tab');
    await expect(window.getByText('Use a target from 16 to 30 °C.')).toBeVisible();
    await window.getByRole('button', { name: /Save All Changes/ }).click();
    await expect(window.getByRole('status')).toContainText('Review the highlighted');
    await temperature.fill('23');
    await window.getByRole('button', { name: /Save All Changes/ }).click();
    await expect(window.getByRole('status')).toContainText('Master Suite configuration saved.');
    await temperature.fill('24');
    await window.getByRole('button', { name: 'Discard Changes' }).click();
    await window.getByRole('dialog', { name: 'Discard room changes?' }).getByRole('button', { name: 'Confirm' }).click();
    await expect(temperature).toHaveValue('23');

    await window.getByRole('tab', { name: /Devices/ }).click();
    await expect(window.getByText('Physical assignment ≠ owner permission')).toBeVisible();
    const spare = window.getByText('1 available · NEW').locator('xpath=ancestor::article');
    await expect(spare).toContainText('LIMITED'); await expect(spare).toContainText('LOCK'); await expect(spare).toContainText('UNLOCK');
    await spare.getByRole('button', { name: 'Allocate' }).click();
    await expect(window.getByRole('status')).toContainText('Owner policy remains LIMITED with unchanged commands.');
    const allocated = window.getByText('SL220-A001 · ONLINE').locator('xpath=ancestor::article');
    await expect(allocated).toContainText('LOCK'); await expect(allocated).toContainText('UNLOCK');
    await expect(window.getByRole('button', { name: 'No stock' }).first()).toBeDisabled();
    await window.locator('.room-center').evaluate((element) => { element.scrollTop = 0; });
    await window.waitForTimeout(5200);
    await window.screenshot({ path: path.join(artifactDirectory, 'phase11-room-devices-desktop.png') });

    await electronApp.evaluate(({ BrowserWindow }) => { const browserWindow = BrowserWindow.getAllWindows()[0]; browserWindow?.setMinimumSize(320, 600); browserWindow?.setBounds({ x: 0, y: 0, width: 390, height: 844 }); });
    await window.waitForTimeout(500);
    await window.getByRole('tab', { name: 'Configuration' }).click();
    await window.waitForTimeout(350);
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await window.screenshot({ path: path.join(artifactDirectory, 'phase11-room-configurator-mobile.png'), clip: { x: 0, y: 0, width: 390, height: 844 } });

    const summaryOpener = window.getByRole('button', { name: 'Open room summary' });
    await summaryOpener.click();
    const summary = window.getByRole('dialog', { name: 'Room summary and save controls' });
    await expect(summary.getByRole('button', { name: 'Close room summary' })).toBeFocused();
    await window.waitForTimeout(250);
    await window.screenshot({ path: path.join(artifactDirectory, 'phase11-room-mobile-summary.png'), clip: { x: 0, y: 0, width: 390, height: 844 } });
    await window.keyboard.press('Escape'); await expect(summaryOpener).toBeFocused();
    const directoryOpener = window.getByRole('button', { name: 'Open room directory' }); await directoryOpener.click();
    const directory = window.getByRole('dialog', { name: 'Room directory' }); await expect(directory.getByRole('button', { name: 'Close room directory' })).toBeFocused();
    await window.keyboard.press('Escape'); await expect(directoryOpener).toBeFocused();
    const navOpener = window.getByRole('button', { name: 'Open navigation' }); await navOpener.click();
    const navigation = window.getByRole('dialog', { name: 'Primary navigation menu' }); await expect(navigation.getByRole('button', { name: 'Close navigation' })).toBeFocused();
    await window.keyboard.press('Escape'); await expect(navOpener).toBeFocused();
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    const undersizedText = await window.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('.room-configurator-page *')).flatMap((element) => {
      const hasDirectText = Array.from(element.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
      if (!hasDirectText || element.getClientRects().length === 0) return [];
      const size = Number.parseFloat(getComputedStyle(element).fontSize);
      return size < 8 ? [`${element.tagName.toLowerCase()}.${element.className}=${size}px`] : [];
    }));
    expect(undersizedText).toEqual([]);
    expect(consoleErrors).toEqual([]); expect(failedRequests).toEqual([]);
  } finally {
    await electronApp.close(); await rm(userDataDirectory, { recursive: true, force: true });
  }
});
