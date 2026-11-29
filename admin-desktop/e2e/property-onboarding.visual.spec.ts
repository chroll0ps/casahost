import path from 'node:path';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { _electron as electron, expect, test } from '@playwright/test';

const projectRoot = path.resolve(process.cwd());
const artifactDirectory = path.join(projectRoot, 'artifacts');

test('renders responsive property onboarding, validation and focus-managed navigation', async () => {
  test.setTimeout(75_000);
  const userDataDirectory = await mkdtemp(path.join(os.tmpdir(), 'casahost-onboarding-e2e-'));
  const previewFile = path.join(userDataDirectory, 'valid-preview.png');
  await writeFile(previewFile, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFElEQVR42mNk+M9Qz0AEYBxVSFUAAN0ABf8S0tAAAAAASUVORK5CYII=', 'base64'));
  const electronApp = await electron.launch({ args: [projectRoot, `--user-data-dir=${userDataDirectory}`] });
  try {
    await mkdir(artifactDirectory, { recursive: true });
    const window = await electronApp.firstWindow();
    const consoleErrors: string[] = [];
    const failedRequests: string[] = [];
    window.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });
    window.on('requestfailed', (request) => failedRequests.push(`${request.url()} ${request.failure()?.errorText ?? ''}`));
    await window.getByRole('button', { name: 'Continue in Demo Mode' }).click();
    await window.getByRole('link', { name: 'Villas' }).click();
    await window.getByRole('button', { name: /Onboard Property/ }).click();
    await expect(window.getByRole('heading', { name: 'Property Profile' })).toBeVisible();

    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1260, 833));
    await window.waitForTimeout(350);
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    const undersizedText = await window.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('.property-onboarding *')).flatMap((element) => {
      const hasDirectText = Array.from(element.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
      if (!hasDirectText || element.getClientRects().length === 0) return [];
      const size = Number.parseFloat(getComputedStyle(element).fontSize);
      return size < 8 ? [`${element.tagName.toLowerCase()}.${element.className}=${size}px:${element.textContent?.trim().slice(0, 40)}`] : [];
    }));
    expect(undersizedText).toEqual([]);
    await expect(window.getByText('Master Suite')).toBeVisible();
    await expect(window.getByText('Staff Room')).toBeVisible();
    await window.screenshot({ path: path.join(artifactDirectory, 'phase9-property-onboarding-desktop.png') });

    const name = window.getByLabel(/Property Name/);
    await name.fill('');
    await window.locator('.onboarding-summary').getByRole('button', { name: /Save & Continue/ }).click();
    await expect(window.getByText('Enter a meaningful property name.')).toBeVisible();
    await expect(name).toBeFocused();
    await window.screenshot({ path: path.join(artifactDirectory, 'phase9-property-onboarding-validation.png') });
    await name.fill('Villa Azure');

    await electronApp.evaluate(({ BrowserWindow }) => {
      const browserWindow = BrowserWindow.getAllWindows()[0];
      browserWindow?.setMinimumSize(320, 600);
      browserWindow?.setBounds({ x: 0, y: 0, width: 390, height: 844 });
    });
    await window.waitForTimeout(350);
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await window.screenshot({ path: path.join(artifactDirectory, 'phase9-property-onboarding-mobile.png'), clip: { x: 0, y: 0, width: 390, height: 844 } });

    const summaryOpener = window.getByRole('button', { name: 'Open live property summary' });
    await summaryOpener.click();
    const summary = window.getByRole('dialog', { name: 'Property Summary' });
    await expect(summary).toContainText('Estimated Device Capacity');
    await expect(summary).toContainText('Platinum');
    await window.waitForTimeout(250);
    await window.screenshot({ path: path.join(artifactDirectory, 'phase9-property-onboarding-mobile-summary.png'), clip: { x: 0, y: 0, width: 390, height: 844 } });
    await window.keyboard.press('Escape');
    await expect(summaryOpener).toBeFocused();

    const navOpener = window.getByRole('button', { name: 'Open navigation' });
    await navOpener.click();
    const navigation = window.getByRole('dialog', { name: 'Primary navigation menu' });
    await expect(navigation.getByRole('button', { name: 'Close navigation' })).toBeFocused();
    await window.keyboard.press('Shift+Tab');
    await expect(navigation.getByRole('button', { name: /Collapse/ })).toBeFocused();
    await window.keyboard.press('Escape');
    await expect(navOpener).toBeFocused();
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

    await window.locator('.onboarding-image-actions input[type="file"]').setInputFiles(previewFile);
    const loadedPreviews = window.getByAltText(/Selected property preview|Preview for Villa Azure/);
    await expect(loadedPreviews).toHaveCount(2);
    await expect.poll(async () => loadedPreviews.evaluateAll((images) => images.every((image) => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0))).toBe(true);
    expect(consoleErrors.filter((message) => /content security policy|blob:/i.test(message))).toEqual([]);
    expect(failedRequests.filter((message) => /blob:/i.test(message))).toEqual([]);
  } finally {
    await electronApp.close();
    await rm(userDataDirectory, { recursive: true, force: true });
  }
});
