import { test, expect } from '@playwright/test';

/**
 * Real Spring-backed acceptance harness. It is opt-in because it requires the
 * isolated R15.11 E2E backend and a running frontend-v2 dev server.
 */
test.describe('R15.11 authenticated Owner Intelligence', () => {
  test.skip(() => process.env.CASAHOST_R15111_REAL_E2E !== '1', 'Set CASAHOST_R15111_REAL_E2E=1 for the isolated Spring-backed run');

  test('uses canonical Owner login and renders a typed proposal', async ({ page, context }) => {
    const webBaseUrl = process.env.CASAHOST_R15111_WEB_URL ?? 'http://localhost:3002';
    const apiBaseUrl = process.env.CASAHOST_R15111_API_URL ?? 'http://localhost:8086';
    const e2eKey = process.env.CASAHOST_E2E_KEY;
    if (!e2eKey) throw new Error('CASAHOST_E2E_KEY is required for the isolated runtime harness');

    const challengeResponses: Array<{ challengeId: string }> = [];
    page.on('response', async (response) => {
      if (response.request().method() !== 'POST' || !response.url().includes('/api/auth/owner/challenges')) return;
      try {
        const body = await response.json();
        if (body?.qrPayload?.includes('/temporary/')) challengeResponses.push(body);
      } catch {
        // Ignore non-JSON responses from the login page.
      }
    });

    await page.goto(`${webBaseUrl}/login`, { waitUntil: 'networkidle' });
    await page.getByRole('tab', { name: 'Temporary code' }).click();
    await page.waitForSelector('#temporary-web-code');
    await expect.poll(() => challengeResponses.length, { timeout: 15_000 }).toBeGreaterThan(0);

    const challenge = challengeResponses.at(-1);
    if (!challenge?.challengeId) throw new Error('Owner temporary-code challenge was not created');
    const delivery = await page.request.post(`${apiBaseUrl}/api/dev/e2e/auth/temporary-code?challengeId=${encodeURIComponent(challenge.challengeId)}`, {
      headers: { 'X-Casahost-E2E-Key': e2eKey },
    });
    expect(delivery.ok()).toBe(true);
    const codeResponse = await page.request.get(`${apiBaseUrl}/api/dev/e2e/auth/temporary-code?challengeId=${encodeURIComponent(challenge.challengeId)}`, {
      headers: { 'X-Casahost-E2E-Key': e2eKey },
    });
    expect(codeResponse.ok()).toBe(true);
    const { code } = await codeResponse.json() as { code: string };

    await page.getByLabel('Eight digit temporary code').fill(code);
    await page.getByRole('button', { name: 'Verify code' }).click();
    await page.waitForURL('**/dashboard', { timeout: 30_000 });

    const me = await page.evaluate(async (url) => {
      const response = await fetch(`${url}/api/auth/me`, { credentials: 'include' });
      return { status: response.status, body: await response.json() };
    }, apiBaseUrl);
    expect(me.status).toBe(200);
    expect(me.body.role).toMatch(/OWNER/);
    const ownerCookie = (await context.cookies()).find((cookie) => cookie.name === 'casahost_owner_session');
    expect(ownerCookie?.httpOnly).toBe(true);

    await page.getByRole('button', { name: /Open CasaHost Intelligence/i }).click();
    await page.getByRole('button', { name: /ASK CASAHOST/i }).click();
    await page.getByPlaceholder('Ask CasaHost…').fill('Turn off the light in the bedroom');
    await page.getByRole('button', { name: 'Send message' }).click();
    // The Owner-safe card renders the section label and presentation type in
    // one accessible text run ("ASK CASAHOST DEVICE ACTION"). Match the
    // typed presentation without requiring an implementation-specific node
    // boundary.
    await expect(page.getByText(/DEVICE ACTION/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('E2E R144 Bedroom')).toBeVisible();
    await page.screenshot({ path: '../artifacts/r15.11/r15.11-real-authenticated-proposal.png', fullPage: true });
  });
});
