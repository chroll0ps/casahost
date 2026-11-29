import { test, expect } from '@playwright/test';

test.describe('AUTOMATION_SCENE_BYPASS', () => {
  test.beforeEach(async ({ page }) => {
    // Authenticate with a profile that has limited commands
    await page.goto('/login');
    await page.waitForTimeout(1000);
    await page.evaluate(() => {
      localStorage.setItem('casahost-owner-ui-state', JSON.stringify({
        state: { 
          isAuthenticated: true, 
          simulatorProfile: 'READ_ONLY',
          context: {
            userId: "user-4",
            tenantId: "tenant-alpha",
            memberships: [{ tenantId: "tenant-alpha", membershipType: "AUTHORIZED_MEMBER", propertyIds: ["house-1"] }],
            activePropertyId: "house-1",
            permissions: [
              { capability: "canViewProperty", scope: "PROPERTY", effect: "ALLOW" },
              { capability: "canManageScene", scope: "FEATURE", effect: "ALLOW" },
              { capability: "canManageAutomation", scope: "FEATURE", effect: "ALLOW" },
              { capability: "canViewDevice", scope: "DEVICE", effect: "ALLOW" },
              { capability: "canControlDevice", scope: "DEVICE", effect: "DENY" }
            ]
          }
        },
        version: 0
      }));
    });
  });

  test('SCENE_BYPASS: Scene cannot execute forbidden device commands', async ({ page }) => {
    // User has `canManageScene` ALLOW, but `canControlDevice` DENY
    // They should not be able to trigger scenes that control devices
    await page.goto('/scenes');
    
    // Look for a scene execute button
    const playBtn = page.getByRole('button', { name: /Run/i }).first();
    if (await playBtn.isVisible()) {
      await playBtn.click();
      
      // We expect the UI to show an error or the button to be disabled
      // But if clicked, expect an Access Denied toast or failure
      await expect(page.locator('text=Access Denied').or(page.locator('text=Failed'))).toBeVisible();
    }
  });

  test('AUTOMATION_BYPASS: Automations cannot target devices lacking authorization', async ({ page }) => {
    await page.goto('/automations');
    
    // Attempting to create an automation
    const createBtn = page.getByRole('button', { name: /Create/i }).first();
    if (await createBtn.isVisible()) {
      await createBtn.click();
      
      // When selecting a device action, devices where canControlDevice is DENY should not be available
      // or trying to save it will fail.
      const actionSelect = page.locator('text=Select Device');
      if (await actionSelect.isVisible()) {
        await actionSelect.click();
        // Assume Front Door Lock is not available because of DENY
        await expect(page.locator('text=Front Door Lock')).not.toBeVisible();
      }
    }
  });
});
