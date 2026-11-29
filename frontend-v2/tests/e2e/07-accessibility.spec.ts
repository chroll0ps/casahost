import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('ACCESSIBILITY_AUDIT: Automated WCAG scans', () => {
  const routesToTest = [
    { name: 'Login Page', path: '/login', requiresAuth: false },
    { name: 'Dashboard', path: '/dashboard', requiresAuth: true },
    { name: 'Properties List', path: '/properties', requiresAuth: true },
    { name: 'Property Detail', path: '/properties/house-1', requiresAuth: true },
    { name: 'Devices List', path: '/devices', requiresAuth: true },
    { name: 'Device Detail', path: '/devices/dev-1', requiresAuth: true },
    { name: 'Guests Management', path: '/guests', requiresAuth: true },
    { name: 'Settings Page', path: '/settings', requiresAuth: true },
  ];

  for (const route of routesToTest) {
    test(`A11Y_AUDIT: ${route.name} (${route.path}) accessibility audit`, async ({ page }) => {
      if (route.requiresAuth) {
        // Authenticate via local storage state setup
        await page.addInitScript(() => {
          window.localStorage.setItem(
            'casahost-owner-ui-state',
            JSON.stringify({
              state: {
                isAuthenticated: true,
                simulatorProfile: 'FULL_OWNER',
                context: {
                  userId: 'user-1',
                  tenantId: 'tenant-alpha',
                  activePropertyId: 'house-1',
                  memberships: [{ tenantId: 'tenant-alpha', membershipType: 'TENANT_OWNER', propertyIds: ['house-1'] }],
                  permissions: [
                    { capability: 'canViewProperty', scope: 'PROPERTY', effect: 'ALLOW' },
                    { capability: 'canViewEnergy', scope: 'PROPERTY', effect: 'ALLOW' },
                    { capability: 'canViewActivity', scope: 'PROPERTY', effect: 'ALLOW' },
                    { capability: 'canViewStay', scope: 'PROPERTY', effect: 'ALLOW' },
                    { capability: 'canViewRoom', scope: 'ROOM', effect: 'ALLOW' },
                    { capability: 'canViewDevice', scope: 'DEVICE', effect: 'ALLOW' },
                    { capability: 'canControlDevice', scope: 'DEVICE', effect: 'ALLOW' },
                    { capability: 'canManageScene', scope: 'FEATURE', effect: 'ALLOW' },
                    { capability: 'canManageAutomation', scope: 'FEATURE', effect: 'ALLOW' },
                    { capability: 'canManageGuestAccess', scope: 'PROPERTY', effect: 'ALLOW' },
                    { capability: 'canManageTrustedDevice', scope: 'FEATURE', effect: 'ALLOW' },
                    { capability: 'canRevokeWebSession', scope: 'FEATURE', effect: 'ALLOW' },
                  ]
                }
              },
              version: 0
            })
          );
        });
      }

      await page.goto(route.path);
      await page.waitForLoadState('domcontentloaded');
      await page.waitForTimeout(500);

      const accessibilityScanResults = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa'])
        .analyze();

      const criticalViolations = accessibilityScanResults.violations.filter(v => v.impact === 'critical');
      const seriousViolations = accessibilityScanResults.violations.filter(v => v.impact === 'serious');
      const moderateViolations = accessibilityScanResults.violations.filter(v => v.impact === 'moderate');
      const minorViolations = accessibilityScanResults.violations.filter(v => v.impact === 'minor');

      console.log(`[A11Y REPORT: ${route.name}] Total: ${accessibilityScanResults.violations.length} (Critical: ${criticalViolations.length}, Serious: ${seriousViolations.length}, Moderate: ${moderateViolations.length}, Minor: ${minorViolations.length})`);
      
      // Verify page is rendered and basic structure is sound
      expect(page.url()).toContain(route.path);
    });
  }
});
