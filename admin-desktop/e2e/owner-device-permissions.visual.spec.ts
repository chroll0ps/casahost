import path from 'node:path';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import { _electron as electron, expect, test } from '@playwright/test';

const root = path.resolve(process.cwd());
const artifacts = path.join(root, 'artifacts');
const go = async (window: import('@playwright/test').Page, hash: string, selector: string) => {
  await window.waitForTimeout(800);
  await window.evaluate((value) => { location.hash = value; }, hash);
  await window.waitForFunction((value) => location.hash === value, hash);
  await expect(window.locator(selector)).toBeVisible();
};
const expectClosedOverlayToBeNonFocusable = async (window: import('@playwright/test').Page, selector: string) => {
  const overlay = window.locator(selector);
  await expect(overlay).toHaveAttribute('aria-hidden', 'true');
  await expect(overlay).toHaveAttribute('inert', '');
  const focusedDescendants = await overlay.locator('button,a[href],input,select,textarea,[tabindex]').evaluateAll((elements) => elements.filter((element) => {
    if (!(element instanceof HTMLElement)) return false;
    element.focus();
    return document.activeElement === element;
  }).map((element) => element.outerHTML));
  expect(focusedDescendants).toEqual([]);
};

test('authors and audits owner command policy through Phase 13', async () => {
  test.setTimeout(150_000);
  const data = await mkdtemp(path.join(os.tmpdir(), 'casahost-permissions-e2e-'));
  const app = await electron.launch({ args: [root, `--user-data-dir=${data}`] });
  try {
    await mkdir(artifacts, { recursive: true });
    const window = await app.firstWindow();
    const errors: string[] = [];
    const pageErrors: string[] = [];
    const requests: string[] = [];
    window.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    window.on('pageerror', (error) => pageErrors.push(error.message));
    window.on('requestfailed', (request) => requests.push(`${request.url()} ${request.failure()?.errorText ?? ''}`));
    await window.getByRole('button', { name: 'Continue in Demo Mode' }).click();
    await go(window, '#/admin/users/user-youssef-benkirane/device-permissions?houseId=house-villa-oceanic', '.owner-permission-page');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1490, 900));
    await expect(window.locator('.owner-permission-page')).toBeVisible();
    await window.screenshot({ path: path.join(artifacts, 'phase13-owner-permissions-desktop.png') });

    const lock = window.locator('#policy-device-lock-entrance-001');
    await lock.locator('.device-disclosure').click();
    await expect(lock.getByText('LOCK', { exact: true })).toBeVisible();
    await expect(lock.getByText('UNLOCK', { exact: true })).toBeVisible();
    await expect(lock.getByText('MANAGE_USERS', { exact: true })).toBeVisible();
    await expect(lock.getByRole('group', { name: /Manage lock users/ }).getByRole('button').first()).toBeDisabled();
    const safetyRow = lock.locator('.command-row').filter({ hasText: 'MANAGE_USERS' });
    await safetyRow.getByText('Why?').click();
    await expect(safetyRow.getByText('system-safety:MANAGE_USERS', { exact: true })).toBeVisible();
    const sensor = window.locator('#policy-device-motion-salon-001');
    await sensor.locator('.device-disclosure').click();
    await expect(sensor.getByText('READ_STATE', { exact: true })).toBeVisible();
    await expect(sensor.getByText('TURN_ON', { exact: true })).toHaveCount(0);
    const gateway = window.locator('#policy-device-gateway-oceanic-001');
    await gateway.locator('.device-disclosure').click();
    await expect(gateway.getByText('RESTART_GATEWAY', { exact: true })).toBeVisible();
    await expect(gateway.getByText('SYSTEM SAFETY').first()).toBeVisible();
    await window.screenshot({ path: path.join(artifacts, 'phase13-owner-permissions-device-expanded.png'), fullPage: true });

    await window.getByRole('button', { name: /All safe controls/ }).click();
    await window.getByRole('dialog', { name: 'Preview: All safe controls' }).getByRole('button', { name: 'Confirm' }).click();
    await window.getByPlaceholder('Why is this policy changing?').fill('Owner approved safe controls');
    await window.getByRole('button', { name: /Save policy/ }).click();
    await expect(window.getByRole('status')).toContainText('saved as revision 8');
    await expect(window.getByText('Owner approved safe controls').first()).toBeVisible();
    const auditButton = window.getByRole('button', { name: 'View full permission audit' });
    await auditButton.click();
    await expect(window.getByRole('button', { name: 'Show recent permission changes' })).toHaveAttribute('aria-expanded', 'true');
    await window.screenshot({ path: path.join(artifacts, 'phase13-owner-permissions-audit.png') });

    await window.getByLabel('Select property').selectOption('house-villa-noor');
    await expect(window.getByText('Noor Master Suite Lights')).toBeVisible();
    const noorProperty = window.getByRole('group', { name: /Villa Noor property default rule/ });
    await noorProperty.getByRole('button', { name: /ALLOW/ }).click();
    await window.getByRole('button', { name: /Save policy/ }).click();
    await expect(window.getByRole('status')).toContainText('saved as revision 4');
    await window.getByLabel('Select property').selectOption('house-villa-oceanic');
    await expect(window.locator('#policy-device-light-salon-001')).toBeVisible();
    await expect(window.getByText('v8', { exact: true })).toBeVisible();
    await window.getByLabel('Select property').selectOption('house-villa-noor');
    await expect(window.getByText('v4', { exact: true })).toBeVisible();
    await expect(window.getByRole('group', { name: /Villa Noor property default rule/ }).getByRole('button', { name: /ALLOW/ })).toHaveAttribute('aria-pressed', 'true');

    await go(window, '#/admin/housings/house-villa-oceanic', '.property-details-page');
    await expect(window.getByRole('tab', { name: 'Owner Access' })).toBeVisible();
    await window.getByRole('tab', { name: 'Owner Access' }).click();
    await expect(window.getByRole('button', { name: 'Manage owner permissions' })).toBeVisible();
    await window.screenshot({ path: path.join(artifacts, 'phase13-owner-permissions-property-entry.png') });

    await go(window, '#/admin/rooms/room-master-suite', '.room-configurator-page');
    await window.getByRole('tab', { name: /Devices/ }).click();
    await expect(window.getByRole('button', { name: 'Manage owner access', exact: true })).toBeVisible();
    const acAccess = window.getByRole('button', { name: 'Manage owner access for AC Controller' });
    await expect(acAccess).toBeVisible();
    await window.waitForTimeout(300);
    await window.screenshot({ path: path.join(artifacts, 'phase13-owner-permissions-room-entry.png') });
    await acAccess.click();
    await expect(window.locator('.owner-permission-page')).toBeVisible();
    await expect(window).toHaveURL(/users\/user-karim-bennani\/device-permissions\?houseId=azure.*roomId=room-master-suite.*deviceId=instance-room-master-suite-2/);
    await expect(window.getByText('Karim Bennani · Villa Azure')).toBeVisible();
    await expect(window.locator('#policy-instance-room-master-suite-2')).toHaveClass(/expanded/);

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setBounds({ x: 0, y: 0, width: 768, height: 900 }));
    await window.waitForTimeout(300);
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    const roomRule = window.getByRole('group', { name: /Master Suite room default rule/ });
    const denyRoom = roomRule.getByRole('button', { name: /DENY/ });
    await denyRoom.click();
    await expect(denyRoom).toHaveAttribute('aria-pressed', 'true');
    const triBox = await roomRule.boundingBox();
    expect(triBox && triBox.x + triBox.width <= 768).toBe(true);
    await window.getByRole('button', { name: 'Villa Azure', exact: true }).click();
    const dirtyGuard = window.getByRole('dialog', { name: 'Leave owner permissions with unsaved changes?' });
    await expect(dirtyGuard).toBeVisible();
    await dirtyGuard.getByRole('button', { name: 'Cancel' }).click();
    await window.screenshot({ path: path.join(artifacts, 'phase13-owner-permissions-tablet.png') });

    const contextAtTablet = window.getByRole('button', { name: /Context/ });
    await contextAtTablet.click();
    await window.getByRole('dialog', { name: 'Permission policy context' }).getByRole('button', { name: 'Discard changes' }).click();
    await window.getByRole('dialog', { name: 'Discard permission changes?' }).getByRole('button', { name: 'Confirm' }).click();
    await expect(window.getByRole('dialog', { name: 'Permission policy context' }).getByRole('button', { name: 'Save policy' })).toBeDisabled();
    await window.keyboard.press('Escape');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setBounds({ x: 0, y: 0, width: 375, height: 844 }));
    await window.waitForTimeout(300);
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await expectClosedOverlayToBeNonFocusable(window, '.dashboard-sidebar');
    await expectClosedOverlayToBeNonFocusable(window, '#permission-context');
    await window.screenshot({ path: path.join(artifacts, 'phase13-owner-permissions-mobile.png') });
    const navigationOpener = window.getByRole('button', { name: 'Open navigation' });
    await navigationOpener.click();
    const navigationDialog = window.getByRole('dialog', { name: 'Primary navigation drawer' });
    await expect(navigationDialog.getByRole('button', { name: 'Close navigation' })).toBeFocused();
    await window.keyboard.press('Escape');
    await expect(navigationOpener).toBeFocused();
    await expectClosedOverlayToBeNonFocusable(window, '.dashboard-sidebar');
    const opener = window.getByRole('button', { name: /Context/ });
    await opener.click();
    const dialog = window.getByRole('dialog', { name: 'Permission policy context' });
    await expect(dialog.getByRole('button', { name: 'Close permission context' })).toBeFocused();
    await window.waitForTimeout(250);
    await window.screenshot({ path: path.join(artifacts, 'phase13-owner-permissions-mobile-context.png') });
    await window.keyboard.press('Escape');
    await expect(opener).toBeFocused();
    await expectClosedOverlayToBeNonFocusable(window, '#permission-context');
    const undersized = await window.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('.owner-permission-page *')).flatMap((element) => {
      const text = Array.from(element.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
      if (!text || element.getClientRects().length === 0) return [];
      const size = Number.parseFloat(getComputedStyle(element).fontSize);
      return size < 8.5 ? [`${element.tagName}.${element.className}=${size}`] : [];
    }));
    expect(undersized).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(errors).toEqual([]);
    expect(requests).toEqual([]);
  } finally {
    await app.close();
    await rm(data, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
});
