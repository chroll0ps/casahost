import { test, expect } from '@playwright/test';

test.describe('R15.11 flagship Owner Intelligence', () => {
  test('renders the notch, command center, and typed device proposal', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    await page.route('**/api/auth/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: 'usr_1', email: 'anas@example.com', firstName: 'Anas', lastName: 'Benjelloun', role: 'OWNER', tenants: [{ id: 'tenant-1', name: 'CasaHost', status: 'ACTIVE' }] } }) }));
    await page.route('**/api/owner/properties', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id: 'house-1', name: "Villa d'Anfa", address: 'Casablanca, Morocco', timezone: 'Africa/Casablanca', status: 'ACTIVE' }]) }));
    await page.route('**/api/owner/properties/house-1/recommendations', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id: 'rec-1', type: 'SCHEDULE_OPPORTUNITY', titleKey: 'Salon light routine', suggestedLocalTime: '23:00', status: 'GENERATED' }]) }));
    await page.route('**/api/auth/csrf', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    await page.route('**/api/owner/properties/house-1/assistant/conversations', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ conversationId: 'conversation-e2e', propertyId: 'house-1', propertyName: "Villa d'Anfa", presentations: [] }) }));
    await page.route('**/api/owner/properties/house-1/assistant/conversations/*/turns', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ conversationId: 'conversation-e2e', propertyId: 'house-1', propertyName: "Villa d'Anfa", presentations: [{ id: 'p-1', type: 'DEVICE_ACTION_PROPOSAL', message: 'I prepared this action for your confirmation.', deviceProposal: { proposalId: 'proposal-1', propertyName: "Villa d'Anfa", roomName: 'Salon', deviceName: 'Salon ceiling light', action: 'TURN_OFF', confirmationState: 'PENDING_CONFIRMATION' } }], status: 'WAITING_FOR_CONFIRMATION' }) }));
    await page.route('**/api/owner/properties/house-1/assistant/conversations/*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ conversationId: 'conversation-e2e', propertyId: 'house-1', propertyName: "Villa d'Anfa", presentations: [], status: 'READY' }) }));
    await page.addInitScript(() => { sessionStorage.clear(); localStorage.setItem('casahost-owner-ui-state', JSON.stringify({ state: { isAuthenticated: true, user: { id: 'usr_1', name: 'Anas Benjelloun', email: 'anas@example.com', role: 'owner' }, context: { userId: 'usr_1', tenantId: 'tenant-1', memberships: [], permissions: [] } }, version: 2 })); });
    await page.goto('/dashboard');
    await expect(page.getByRole('button', { name: /Open CasaHost Intelligence/i })).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: '../artifacts/r15.11/r15.11-dashboard-notch.png', fullPage: true });
    await page.getByRole('button', { name: /Open CasaHost Intelligence/i }).click();
    await expect(page.getByRole('dialog', { name: /CasaHost Intelligence/i })).toBeVisible();
    await page.screenshot({ path: '../artifacts/r15.11/r15.11-now-panel.png', fullPage: true });
    await page.getByRole('button', { name: /ASK CASAHOST/i }).click();
    await page.screenshot({ path: '../artifacts/r15.11/r15.11-chat-panel.png', fullPage: true });
    await page.getByPlaceholder('Ask CasaHost…').fill('Turn off the salon light');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByText('DEVICE ACTION')).toBeVisible();
    await expect(page.getByText('Salon ceiling light')).toBeVisible();
    expect(requests.some((url) => /fastapi|\/internal\/ai\/v1|mlflow|hivemq|mqtt|postgres|supabase/i.test(url))).toBe(false);
    await page.screenshot({ path: '../artifacts/r15.11/r15.11-authenticated-proposal.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: '../artifacts/r15.11/r15.11-mobile-assistant.png', fullPage: true });
  });
});
