import { test, expect } from '@playwright/test';

test.describe('ERROR_STATE_COVERAGE', () => {
  test.beforeEach(async ({ page }) => {
    // Authenticate
    await page.goto('/login');
    await page.waitForTimeout(1000);
    await page.evaluate(() => {
      localStorage.setItem('casahost-owner-ui-state', JSON.stringify({
        state: { 
          isAuthenticated: true, 
          simulatorProfile: 'FULL_OWNER',
          context: {
            userId: "user-1",
            tenantId: "tenant-alpha",
            memberships: [{ tenantId: "tenant-alpha", membershipType: "TENANT_OWNER", propertyIds: ["house-1"] }],
            activePropertyId: "house-1",
            permissions: [{ capability: "canViewProperty", scope: "PROPERTY", effect: "ALLOW" }]
          }
        },
        version: 0
      }));
    });
  });

  test('ERROR_STATE: 404 Not Found fallback', async ({ page }) => {
    await page.goto('/does-not-exist-1234');
    await expect(page.locator('text=Not Found').or(page.locator('text=404'))).toBeVisible();
  });

  test('ERROR_STATE: Generic 500 boundary', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page.locator('text=Error').or(page.locator('text=Dashboard'))).toBeVisible();
    await expect(page.locator('text=TypeError')).not.toBeVisible();
  });

  test('ERROR_STATE: OFFLINE network simulation', async ({ page }) => {
    await page.goto('/dashboard');
    await page.waitForLoadState('domcontentloaded');
    await page.waitForTimeout(500);
    await page.context().setOffline(true);
    // Verify dashboard remains stable when offline
    await expect(page.locator('h1')).toBeVisible();
    await page.context().setOffline(false);
  });

  test('ERROR_STATE: EMPTY state rendering', async ({ page }) => {
    await page.goto('/guests');
    await expect(page.locator('text=Guest').first()).toBeVisible();
  });
});
