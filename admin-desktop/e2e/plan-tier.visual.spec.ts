import path from 'node:path';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import { _electron as electron, expect, test } from '@playwright/test';

const projectRoot = path.resolve(process.cwd());
const artifactDirectory = path.join(projectRoot, 'artifacts');

test('renders responsive plan eligibility, reconciles restrictions and manages compact focus', async () => {
  test.setTimeout(90_000);
  const userDataDirectory = await mkdtemp(path.join(os.tmpdir(), 'casahost-plan-tier-e2e-'));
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
    await window.locator('.onboarding-summary').getByRole('button', { name: /Save & Continue/ }).click();
    await expect(window.getByRole('heading', { name: 'Choose Your Management Plan' })).toBeVisible();

    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1260, 833));
    await window.waitForTimeout(500);
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await expect(window.getByRole('radio', { name: 'Gold plan, selected' })).toBeVisible();
    await expect(window.getByText(/Capacity exceeds this tier/)).toBeVisible();
    await window.screenshot({ path: path.join(artifactDirectory, 'phase10-plan-tier-desktop.png') });

    await window.getByRole('radio', { name: 'Silver plan' }).click();
    await expect(window.getByRole('radio', { name: 'Silver plan, selected' })).toBeVisible();
    await expect(window.getByRole('heading', { name: 'Preparing plans and eligibility' })).toHaveCount(0);
    await expect(window.getByRole('status')).toContainText('Silver selected. 3 unavailable modules removed for Silver.');
    await expect(window.getByText(/Requires Gold plan or higher/).first()).toBeVisible();
    await expect(window.locator('.plan-selection-summary')).toContainText('Not applied');
    await window.screenshot({ path: path.join(artifactDirectory, 'phase10-plan-tier-restricted.png') });

    await window.getByText('Eligibility details').first().click();
    const eligibilityDetails = window.locator('#module-details-module-energy');
    await expect(eligibilityDetails).toContainText('Required devices');
    await expect(eligibilityDetails).toContainText('Approved energy meter or circuit monitor');
    await window.getByText('Eligibility details').first().click();

    await window.getByRole('radio', { name: 'Signature plan' }).click();
    await expect(window.getByRole('radio', { name: 'Signature plan, selected' })).toBeVisible();
    await expect(window.locator('.plan-selection-summary').getByText('Contact Sales').first()).toBeVisible();

    await electronApp.evaluate(({ BrowserWindow }) => {
      const browserWindow = BrowserWindow.getAllWindows()[0];
      browserWindow?.setMinimumSize(320, 600);
      browserWindow?.setBounds({ x: 0, y: 0, width: 390, height: 844 });
    });
    await window.waitForTimeout(400);
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await window.screenshot({ path: path.join(artifactDirectory, 'phase10-plan-tier-mobile.png'), clip: { x: 0, y: 0, width: 390, height: 844 } });

    const summaryOpener = window.getByRole('button', { name: 'Open selection summary' });
    await summaryOpener.click();
    const summary = window.getByRole('dialog', { name: 'Your Selection Summary' });
    await expect(summary.getByRole('button', { name: 'Close drawer' })).toBeFocused();
    await expect(summary).toContainText('Unlimited Devices');
    await window.waitForTimeout(250);
    await window.screenshot({ path: path.join(artifactDirectory, 'phase10-plan-tier-mobile-summary.png'), clip: { x: 0, y: 0, width: 390, height: 844 } });
    await window.keyboard.press('Escape');
    await expect(summaryOpener).toBeFocused();

    const navOpener = window.getByRole('button', { name: 'Open navigation' });
    await navOpener.click();
    const navigation = window.getByRole('dialog', { name: 'Primary navigation menu' });
    await expect(navigation.getByRole('button', { name: 'Close navigation' })).toBeFocused();
    await window.keyboard.press('Escape');
    await expect(navOpener).toBeFocused();
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    const undersizedText = await window.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('.plan-tier-page *')).flatMap((element) => {
      const hasDirectText = Array.from(element.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
      if (!hasDirectText || element.getClientRects().length === 0) return [];
      const size = Number.parseFloat(getComputedStyle(element).fontSize);
      return size < 8 ? [`${element.tagName.toLowerCase()}.${element.className}=${size}px`] : [];
    }));
    expect(undersizedText).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(failedRequests).toEqual([]);

    await window.evaluate(() => { document.location.hash = '#/admin/housings/unknown-onboarding-id/onboarding/plan'; });
    await expect(window.getByRole('heading', { name: 'Onboarding draft is unavailable' })).toBeVisible();
    await expect(window.getByRole('button', { name: 'Return to Property Details' })).toBeVisible();
    await expect(window.getByRole('button', { name: 'Retry plans' })).toHaveCount(0);
  } finally {
    await electronApp.close();
    await rm(userDataDirectory, { recursive: true, force: true });
  }
});
