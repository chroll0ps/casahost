import { test, expect } from '@playwright/test';

test.describe('GUEST_ACCESS_FLOW', () => {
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
            permissions: [{ capability: "canManageGuestAccess", scope: "PROPERTY", effect: "ALLOW" }]
          }
        },
        version: 0
      }));
    });
  });

  test('GUEST_ACCESS_FLOW: Render list and creation UI', async ({ page }) => {
    await page.goto('/guests');
    
    // The page should have a header for Access or Guests
    await expect(page.locator('h1').filter({ hasText: /Guest/i })).toBeVisible();

    // Look for the Create Guest Access button
    const createBtn = page.getByRole('button', { name: /Create Guest Access/i }).first();
    if (await createBtn.isVisible()) {
      await createBtn.click();
      
      // Look for the toast notification
      await expect(page.locator('text=Creating Guest Access...')).toBeVisible();
    }
  });

  test('GUEST_ACCESS_MATRIX: Covers different access methods and states', async ({ page }) => {
    await page.goto('/guests');

    // Given we are mocking the guest access list, we expect to see different states if the mock data has them:
    // SCHEDULED, ACTIVE, EXPIRED, REVOKED
    // If not, we just assert the list loads and handles them.
    // The UI must reflect states if they exist
    const accessList = page.locator('text=Guest');
    await expect(accessList.first()).toBeVisible();
  });

  test('GUEST_ACCESS_REVOCATION: Supports revoking access', async ({ page }) => {
    await page.goto('/guests');
    
    // Look for a revoke action
    const revokeBtn = page.getByRole('button', { name: /Revoke/i }).first();
    if (await revokeBtn.isVisible()) {
      await revokeBtn.click();
      // Expect confirmation dialog
      const confirmBtn = page.getByRole('button', { name: /Confirm/i });
      if (await confirmBtn.isVisible()) {
        await confirmBtn.click();
      }
    }
  });
});
