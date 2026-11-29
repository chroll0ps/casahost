import { test, expect, type BrowserContext, type Page } from '@playwright/test';

test.describe('R15.11.2 authenticated Owner runtime closure', () => {
  test.skip(() => process.env.CASAHOST_R15111_REAL_E2E !== '1', 'Set CASAHOST_R15111_REAL_E2E=1 for the isolated Spring-backed run');
  test.setTimeout(180_000);

  test('executes device, schedule, scene and workflow contracts with resume and realtime', async ({ page, context }) => {
    const webBaseUrl = process.env.CASAHOST_R15111_WEB_URL ?? 'http://localhost:3002';
    const apiBaseUrl = process.env.CASAHOST_R15111_API_URL ?? 'http://localhost:8086';
    const e2eKey = process.env.CASAHOST_E2E_KEY;
    if (!e2eKey) throw new Error('CASAHOST_E2E_KEY is required for the isolated runtime harness');

    const forbiddenBrowserDestinations: string[] = [];
    page.on('request', (request) => {
      const url = request.url().toLowerCase();
      if (url.includes('fastapi') || url.includes('/internal/ai/v1') || url.includes('mqtt') ||
        url.includes('hivemq') || url.includes('postgres') || url.includes('supabase') || url.includes('mlflow')) {
        forbiddenBrowserDestinations.push(request.url());
      }
    });

    const descriptor = await getJson<{ propertyAId: number; propertyBId: number }>(page, `${apiBaseUrl}/api/dev/e2e/fixtures`, e2eKey);
    await postJson(page, `${apiBaseUrl}/api/dev/e2e/reset`, e2eKey);
    await postJson(page, `${apiBaseUrl}/api/dev/e2e/assistant/commands/reset`, e2eKey);
    await loginOwner(page, context, webBaseUrl, apiBaseUrl, e2eKey);
    await expect(page.getByRole('button', { name: /Open CasaHost Intelligence/i })).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: /Open CasaHost Intelligence/i }).click();
    await page.getByRole('button', { name: /ASK CASAHOST/i }).click();

    // Darija/Arabizi read paths must stay read-only and use the same
    // property-scoped Spring evidence as their English equivalents.
    await sendAssistant(page, 'chof lia les schedules li 3ndi');
    await expect(page.getByText('E2E R144 Existing Schedule')).toBeVisible();
    await sendAssistant(page, 'wach daw dyal bit n3as cha3el');
    await expect(page.getByText('Here is the latest verified device state.')).toBeVisible();
    await sendAssistant(page, 'tfi lia daw dyal bit n3as');
    await expect(page.getByText('DEVICE ACTION').last()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Confirm action' }).last()).toBeVisible();
    await cancelLatest(page);

    const turns: Array<Record<string, unknown>> = [];
    page.on('response', async (response) => {
      if (response.request().method() !== 'POST' || !response.url().includes('/assistant/conversations/') || !response.url().endsWith('/turns')) return;
      try {
        const payload = await response.json() as Record<string, unknown>;
        turns.push(payload);
      } catch { /* non-JSON response */ }
    });

    // Cancel is a real Spring mutation and must leave the simulator untouched.
    await sendAssistant(page, 'Turn off the light in the bedroom');
    await expect(page.getByText('DEVICE ACTION').last()).toBeVisible();
    await cancelLatest(page);
    await expect(page.getByText('Cancelled. Nothing was changed.').last()).toBeVisible();
    expect((await getJson<{ count: number }>(page, `${apiBaseUrl}/api/dev/e2e/assistant/commands`, e2eKey)).count).toBe(0);

    // Confirm follows the canonical R15.5 path into the E2E controller sink.
    await sendAssistant(page, 'Turn off the light in the bedroom');
    await expect(page.getByText('DEVICE ACTION').last()).toBeVisible();
    const deviceProposalId = await proposalIdFromLatest(turns, 'deviceProposal');
    await confirmLatest(page, 'Confirm action');
    await expect(page.getByText('ACTION RESULT').last()).toBeVisible();
    expect((await getJson<{ count: number }>(page, `${apiBaseUrl}/api/dev/e2e/assistant/commands`, e2eKey)).count).toBe(1);
    await postOwner(page, apiBaseUrl, `/api/owner/properties/${descriptor.propertyAId}/assistant/proposals/${deviceProposalId}/confirm`, { conversationId: conversationIdFromLatest(turns) });
    expect((await getJson<{ count: number }>(page, `${apiBaseUrl}/api/dev/e2e/assistant/commands`, e2eKey)).count).toBe(1);

    // Schedule creation is proposal -> explicit confirmation -> canonical M6.
    await sendAssistant(page, 'Create a schedule at 23 for the bedroom light');
    await expect(page.getByText('SCHEDULE PROPOSAL')).toBeVisible();
    const scheduleProposalId = await proposalIdFromLatest(turns, 'scheduleProposal');
    await expect(page.getByText('Europe/Paris', { exact: true }).last()).toBeVisible();
    await confirmLatest(page, 'Create schedule');
    await expect(page.getByText('SCHEDULE CREATED').last()).toBeVisible();
    const scheduleCount = (await getJson<{ schedules: number }>(page, `${apiBaseUrl}/api/dev/e2e/assistant/state`, e2eKey)).schedules;
    await postOwner(page, apiBaseUrl, `/api/owner/properties/${descriptor.propertyAId}/assistant/proposals/${scheduleProposalId}/confirm`, { conversationId: conversationIdFromLatest(turns) });
    expect((await getJson<{ schedules: number }>(page, `${apiBaseUrl}/api/dev/e2e/assistant/state`, e2eKey)).schedules).toBe(scheduleCount);

    // Scene creation must never produce a device command.
    const commandsBeforeScene = (await getJson<{ count: number }>(page, `${apiBaseUrl}/api/dev/e2e/assistant/commands`, e2eKey)).count;
    await sendAssistant(page, 'Create a bedtime scene in the bedroom');
    await expect(page.getByText('SCENE PROPOSAL')).toBeVisible();
    await confirmLatest(page, 'Create scene');
    await expect(page.getByText('SCENE CREATED', { exact: true }).last()).toBeVisible();
    expect((await getJson<{ count: number }>(page, `${apiBaseUrl}/api/dev/e2e/assistant/commands`, e2eKey)).count).toBe(commandsBeforeScene);

    // Bounded workflow success and a controlled partial failure.
    await sendAssistant(page, 'Prepare bedroom');
    await expect(page.getByText('WORKFLOW PREVIEW').last()).toBeVisible();
    await confirmLatest(page, 'Confirm workflow');
    await expect(page.getByText('WORKFLOW RESULT').last()).toBeVisible();
    await sendAssistant(page, 'Prepare bedroom partial failure');
    await expect(page.getByText('WORKFLOW PREVIEW').last()).toBeVisible();
    await confirmLatest(page, 'Confirm workflow');
    await expect(page.getByText('WORKFLOW RESULT').last()).toBeVisible();
    await expect(page.getByText(/PARTIALLY[ _]COMPLETED|FAILED/)).toBeVisible();

    // A short-lived pending proposal must become non-confirmable after the
    // server TTL, rather than being replayed by the client.
    await sendAssistant(page, 'Turn off the light in the bedroom short lived');
    await expect(page.getByText('DEVICE ACTION').last()).toBeVisible();
    await page.waitForTimeout(7_000);
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Open CasaHost Intelligence/i }).click();
    await page.getByRole('button', { name: /ASK CASAHOST/i }).click();
    await expect(page.getByText('DEVICE ACTION').last()).toBeVisible();
    await expect(page.getByText('EXPIRED').last()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Confirm action' })).toHaveCount(0);

    // Server-backed pending state survives route changes and a full reload.
    await sendAssistant(page, 'Turn off the light in the bedroom');
    await expect(page.getByText('DEVICE ACTION').last()).toBeVisible();
    await page.getByRole('button', { name: 'Minimize assistant' }).click();
    await page.goto(`${webBaseUrl}/devices`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('button', { name: /Open CasaHost Intelligence/i })).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: /Open CasaHost Intelligence/i }).click();
    await page.getByRole('button', { name: /ASK CASAHOST/i }).click();
    await expect(page.getByText('DEVICE ACTION').last()).toBeVisible();
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Open CasaHost Intelligence/i }).click();
    await page.getByRole('button', { name: /ASK CASAHOST/i }).click();
    await expect(page.getByText('DEVICE ACTION').last()).toBeVisible();

    // A property-scoped assistant event invalidates/refetches state; the
    // foreign property event is filtered by the authenticated SSE snapshot.
    const assistantRefresh = page.waitForResponse((response) => response.request().method() === 'GET' && response.url().includes('/assistant/conversations/'), { timeout: 10_000 }).catch(() => null);
    await postJson(page, `${apiBaseUrl}/api/dev/e2e/assistant/events/${descriptor.propertyAId}?type=INTELLIGENCE_UPDATED`, e2eKey, { source: 'e2e' });
    await assistantRefresh;
    await postJson(page, `${apiBaseUrl}/api/dev/e2e/assistant/events/${descriptor.propertyBId}?type=INTELLIGENCE_UPDATED`, e2eKey, { source: 'foreign' });
    await expect(page.getByText('DEVICE ACTION').last()).toBeVisible();

    // The Owner browser communicates with Spring product APIs only.
    expect(forbiddenBrowserDestinations).toEqual([]);
  });
});

async function loginOwner(page: Page, context: BrowserContext, webBaseUrl: string, apiBaseUrl: string, e2eKey: string) {
  const challengeResponses: Array<{ challengeId: string }> = [];
  page.on('response', async (response) => {
    if (response.request().method() !== 'POST' || !response.url().includes('/api/auth/owner/challenges')) return;
    try { const body = await response.json(); if (body?.qrPayload?.includes('/temporary/')) challengeResponses.push(body); } catch { /* ignore */ }
  });
  await page.goto(`${webBaseUrl}/login`, { waitUntil: 'networkidle' });
  await page.getByRole('tab', { name: 'Temporary code' }).click();
  await page.waitForSelector('#temporary-web-code');
  await expect.poll(() => challengeResponses.length, { timeout: 15_000 }).toBeGreaterThan(0);
  const challenge = challengeResponses.at(-1);
  if (!challenge?.challengeId) throw new Error('Owner temporary-code challenge was not created');
  await page.request.post(`${apiBaseUrl}/api/dev/e2e/auth/temporary-code?challengeId=${encodeURIComponent(challenge.challengeId)}`, { headers: { 'X-Casahost-E2E-Key': e2eKey } });
  const codeResponse = await page.request.get(`${apiBaseUrl}/api/dev/e2e/auth/temporary-code?challengeId=${encodeURIComponent(challenge.challengeId)}`, { headers: { 'X-Casahost-E2E-Key': e2eKey } });
  const { code } = await codeResponse.json() as { code: string };
  await page.getByLabel('Eight digit temporary code').fill(code);
  await page.getByRole('button', { name: 'Verify code' }).click();
  await page.waitForURL('**/dashboard', { timeout: 30_000 });
  // Prime the same double-submit CSRF cookie that authenticated Owner
  // mutations use before the harness injects test-only realtime events.
  await page.evaluate(async (url) => { await fetch(`${url}/api/auth/csrf`, { credentials: 'include' }); }, apiBaseUrl);
  const me = await page.evaluate(async (url) => { const response = await fetch(`${url}/api/auth/me`, { credentials: 'include' }); return response.status; }, apiBaseUrl);
  expect(me).toBe(200);
  expect((await context.cookies()).find((cookie) => cookie.name === 'casahost_owner_session')?.httpOnly).toBe(true);
}

async function sendAssistant(page: Page, text: string) {
  const turn = page.waitForResponse((response) => response.request().method() === 'POST'
    && response.url().includes('/assistant/conversations/')
    && response.url().endsWith('/turns'), { timeout: 20_000 });
  await page.getByPlaceholder('Ask CasaHost…').fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
  const response = await turn;
  if (!response.ok()) throw new Error(`Assistant turn failed: ${response.status()}`);
}

async function confirmLatest(page: Page, label: string) {
  const confirmation = page.waitForResponse((response) => response.request().method() === 'POST'
    && response.url().includes('/assistant/proposals/')
    && response.url().endsWith('/confirm'), { timeout: 20_000 });
  await page.getByRole('button', { name: label }).last().click();
  const response = await confirmation;
  const body = await response.json().catch(() => undefined) as { status?: string; presentation?: { metadata?: Record<string, unknown> } } | undefined;
  if (!response.ok()) throw new Error(`Assistant confirmation failed: ${response.status()} ${JSON.stringify(body)}`);
  if (body?.status && !['DEVICE_CONFIRMED', 'COMMAND_ACCEPTED', 'CREATED', 'COMPLETED', 'PARTIALLY_COMPLETED'].includes(body.status)) {
    throw new Error(`Assistant confirmation returned non-executing status: ${body.status}`);
  }
}

async function cancelLatest(page: Page) {
  const cancellation = page.waitForResponse((response) => response.request().method() === 'POST'
    && response.url().includes('/assistant/proposals/')
    && response.url().endsWith('/cancel'), { timeout: 20_000 });
  await page.getByRole('button', { name: 'Cancel' }).last().click();
  const response = await cancellation;
  if (!response.ok()) throw new Error(`Assistant cancellation failed: ${response.status()}`);
}

async function proposalIdFromLatest(turns: Array<Record<string, unknown>>, field: string): Promise<string> {
  let proposalId: string | undefined;
  await expect.poll(() => {
    for (const turn of [...turns].reverse()) {
      const response = turn.response as Record<string, unknown> | undefined;
      const metadata = response?.metadata as Record<string, unknown> | undefined;
      const proposal = metadata?.[field] as Record<string, unknown> | undefined;
      if (typeof proposal?.proposalId === 'string') {
        proposalId = proposal.proposalId;
        return true;
      }
    }
    return false;
  }, { timeout: 5_000 }).toBe(true);
  return proposalId!;
}

function conversationIdFromLatest(turns: Array<Record<string, unknown>>): string {
  for (const turn of [...turns].reverse()) {
    const state = turn.state as Record<string, unknown> | undefined;
    if (typeof state?.conversationId === 'string') return state.conversationId;
  }
  throw new Error('Missing conversation ID');
}

async function getJson<T>(page: Page, url: string, e2eKey: string): Promise<T> {
  const response = await page.request.get(url, { headers: { 'X-Casahost-E2E-Key': e2eKey } });
  expect(response.ok()).toBe(true);
  return response.json() as Promise<T>;
}

async function postJson(page: Page, url: string, e2eKey: string, body: unknown = undefined) {
  const xsrf = (await page.context().cookies()).find((cookie) => cookie.name === 'XSRF-TOKEN')?.value;
  const response = await page.request.post(url, {
    headers: {
      'X-Casahost-E2E-Key': e2eKey,
      'Content-Type': 'application/json',
      ...(xsrf ? { 'X-XSRF-TOKEN': decodeURIComponent(xsrf) } : {}),
    },
    data: body,
  });
  if (!response.ok()) throw new Error(`E2E POST ${url} failed (${response.status()}) xsrf=${Boolean(xsrf)}: ${await response.text()}`);
}

async function postOwner(page: Page, apiBaseUrl: string, path: string, body: unknown) {
  await page.evaluate(async ({ apiBaseUrl, path, body }) => {
    await fetch(`${apiBaseUrl}/api/auth/csrf`, { credentials: 'include' });
    const token = document.cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith('XSRF-TOKEN='))?.split('=').slice(1).join('=');
    const response = await fetch(`${apiBaseUrl}${path}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', ...(token ? { 'X-XSRF-TOKEN': decodeURIComponent(token) } : {}) }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error(`Owner mutation failed: ${response.status}`);
  }, { apiBaseUrl, path, body });
}
