import path from 'node:path';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import { _electron as electron, expect, test } from '@playwright/test';

const projectRoot = path.resolve(process.cwd());
const artifactDirectory = path.join(projectRoot, 'artifacts');

test('operates the Phase 12 catalog, physical inventory and compact overlays', async () => {
  test.setTimeout(120_000);
  const userDataDirectory = await mkdtemp(path.join(os.tmpdir(), 'casahost-inventory-e2e-'));
  const electronApp = await electron.launch({ args: [projectRoot, `--user-data-dir=${userDataDirectory}`] });
  try {
    await mkdir(artifactDirectory, { recursive: true });
    const window = await electronApp.firstWindow(); const consoleErrors: string[] = []; const requestErrors: string[] = [];
    window.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });
    window.on('requestfailed', (request) => requestErrors.push(`${request.url()} ${request.failure()?.errorText ?? ''}`));
    await window.getByRole('button', { name: 'Continue in Demo Mode' }).click();
    await expect(window.getByRole('heading', { name: 'Executive Overview' })).toBeVisible();
    await window.evaluate(() => { document.location.hash = '#/admin/devices'; });
    await expect(window.getByRole('heading', { name: 'IoT Device Inventory' }).first()).toBeVisible();
    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1490, 834)); await window.waitForTimeout(650);
    await expect(window.getByText('Smart Door Lock').first()).toBeVisible(); await expect(window.getByText('Gateway Hub').first()).toBeVisible();
    await expect(window.getByRole('region', { name: 'Device Status Distribution this month: Available 9, Reserved 17, Allocated 13, Attention 4, RMA 1, Retired 0' })).toBeVisible();
    expect(await window.getByRole('button', { name: 'View Smart Door Lock details' }).evaluate((button) => getComputedStyle(button.closest('tr')!.querySelector('.inventory-product')!).backgroundPosition)).toBe('33.333% 33.333%');
    expect(await window.getByRole('button', { name: 'View Gateway Hub details' }).evaluate((button) => getComputedStyle(button.closest('tr')!.querySelector('.inventory-product')!).backgroundPosition)).toBe('0% 0%');
    await expect(window.getByRole('button', { name: 'View all' })).toHaveCount(0);
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await window.screenshot({ path: path.join(artifactDirectory, 'phase12-device-inventory-desktop.png') });

    await window.getByRole('button', { name: 'View Smart Door Lock details' }).click(); const details = window.getByRole('dialog', { name: 'Smart Door Lock' });
    await expect(details).toContainText('CRITICAL sensitivity'); await expect(details).toContainText('LOCK'); await expect(details).toContainText('Serialized physical units');
    await window.screenshot({ path: path.join(artifactDirectory, 'phase12-device-inventory-details.png') }); await details.getByRole('button', { name: 'Close drawer' }).click();

    await window.getByRole('button', { name: 'Add / Pair Device' }).click(); const pairing = window.getByRole('dialog', { name: 'Add / Pair Device' });
    await pairing.getByRole('combobox').first().selectOption('model-1'); const serial = pairing.getByPlaceholder('Example: DL100-24081'); await serial.fill('DL100-01001'); await pairing.getByRole('button', { name: 'Register Device' }).click();
    await expect(pairing.getByText(/already exists/)).toBeVisible(); await expect(serial).toBeFocused(); await window.screenshot({ path: path.join(artifactDirectory, 'phase12-device-inventory-pairing.png') });
    await serial.fill('phase12-new-901'); await pairing.getByRole('button', { name: 'Register Device' }).click(); await expect(window.getByRole('status')).toContainText('PHASE12-NEW-901 registered as warehouse hardware');

    const toolbar = window.locator('.inventory-toolbar'); await toolbar.getByLabel('Device category filter').selectOption('SAFETY'); await toolbar.getByLabel('Stock condition filter').selectOption('NEW'); await toolbar.getByLabel('Search device inventory').fill('Smoke Detector');
    await expect(window.locator('.inventory-table-scroll').getByText('Smoke Detector')).toBeVisible(); await toolbar.getByLabel('Search device inventory').fill('missing serial'); await expect(window.getByRole('heading', { name: 'No inventory matches these filters' })).toBeVisible();
    await window.getByRole('button', { name: /Clear 3 filters/ }).click();

    const availableMetric = window.locator('.inventory-kpis article').first().locator('strong');
    await window.getByRole('button', { name: 'View Smart Door Lock details' }).click(); const allocationDetails = window.getByRole('dialog', { name: 'Smart Door Lock' }); const availableBefore = Number(await availableMetric.textContent()); const reserveButton = allocationDetails.getByRole('button', { name: 'Reserve' }).first(); const targetSerial = (await reserveButton.locator('xpath=ancestor::article').locator('strong').textContent()) ?? ''; const targetUnit = allocationDetails.locator('.inventory-unit-list article').filter({ hasText: targetSerial }); await reserveButton.click();
    const reservation = window.getByRole('dialog', { name: 'Reserve device unit' }); await reservation.getByRole('button', { name: 'Reserve unit' }).click(); await expect(window.getByRole('status')).toContainText('Owner command permissions remain unchanged'); await expect(targetUnit.getByText('Reserved')).toBeVisible(); expect(Number(await availableMetric.textContent())).toBe(availableBefore - 1);
    await targetUnit.getByRole('button', { name: 'Release reservation' }).click(); await window.getByRole('dialog', { name: 'Release reservation?' }).getByRole('button', { name: 'Confirm' }).click(); await expect(targetUnit.getByRole('button', { name: 'Reserve' })).toBeVisible(); expect(Number(await availableMetric.textContent())).toBe(availableBefore);
    await allocationDetails.getByRole('button', { name: 'Mark attention' }).first().click(); await window.getByRole('dialog', { name: 'Mark device for attention?' }).getByRole('button', { name: 'Confirm' }).click(); await expect(allocationDetails.getByText('Attention').first()).toBeVisible(); await expect(window.getByRole('status')).toContainText(/^DL100-\d+ moved to Attention/); await expect(window.getByRole('status')).not.toContainText('undefined'); await allocationDetails.getByRole('button', { name: 'Close drawer' }).click();

    await electronApp.evaluate(({ BrowserWindow }) => { const browserWindow = BrowserWindow.getAllWindows()[0]; browserWindow?.setMinimumSize(320, 600); browserWindow?.setBounds({ x: 0, y: 0, width: 768, height: 900 }); }); await window.waitForTimeout(500);
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true); await window.screenshot({ path: path.join(artifactDirectory, 'phase12-device-inventory-tablet.png') });
    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setBounds({ x: 0, y: 0, width: 390, height: 844 })); await window.waitForTimeout(500);
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true); await window.screenshot({ path: path.join(artifactDirectory, 'phase12-device-inventory-mobile.png'), clip: { x: 0, y: 0, width: 390, height: 844 } });
    const contextOpener = window.getByRole('button', { name: /Context/ }); expect(await window.locator('#inventory-context').evaluate((element) => getComputedStyle(element).visibility)).toBe('hidden'); expect(await window.locator('#inventory-context button').first().evaluate((element) => element.matches(':focus'))).toBe(false); await contextOpener.click(); const context = window.getByRole('dialog', { name: 'Inventory context' }); await expect(context.getByRole('button', { name: 'Close inventory context' })).toBeFocused(); await window.keyboard.press('Shift+Tab'); await expect(context.getByRole('button', { name: 'Close inventory context' })).toBeFocused();
    await window.screenshot({ path: path.join(artifactDirectory, 'phase12-device-inventory-mobile-context.png'), clip: { x: 0, y: 0, width: 390, height: 844 } }); await window.keyboard.press('Escape'); await expect(contextOpener).toBeFocused();
    const filterOpener = window.getByRole('button', { name: /Filters/ }); await filterOpener.click(); const filterDialog = window.getByRole('dialog', { name: 'Inventory filters' }); await expect(filterDialog.getByRole('button', { name: 'Close inventory filters' })).toBeVisible(); await window.keyboard.press('Escape'); await expect(filterOpener).toBeFocused();
    const undersized = await window.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('.device-inventory-page *')).flatMap((element) => { const text = Array.from(element.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()); if (!text || element.getClientRects().length === 0) return []; const size = Number.parseFloat(getComputedStyle(element).fontSize); return size < 8 ? [`${element.tagName}.${element.className}=${size}`] : []; }));
    expect(undersized).toEqual([]); expect(consoleErrors).toEqual([]); expect(requestErrors).toEqual([]);
  } finally { await electronApp.close(); await rm(userDataDirectory, { recursive: true, force: true }); }
});
