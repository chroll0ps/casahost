import { test, expect } from '@playwright/test';

test.describe('LOGIN_FLOW & AUTHENTICATION', () => {
  test('LOGIN_FLOW: User can login via mock passkey flow', async ({ page }) => {
    await page.goto('/login');
    await page.waitForTimeout(1000);
    
    // Check if we are on the login page
    await expect(page.locator('text=Login to Casahost').or(page.locator('text=Casahost')).first()).toBeVisible();

    // Click the passkey login button
    const loginBtn = page.getByRole('button', { name: /Fast-track trusted browser/i });
    await expect(loginBtn).toBeVisible();
    await loginBtn.click();

    // Should arrive at dashboard
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.locator('text=Good evening').first()).toBeVisible();
  });

  test('SESSION_EXPIRY: Application handles unauthenticated user gracefully', async ({ page }) => {
    // Navigate directly to dashboard without logging in
    // Since zustand state defaults to false, it should redirect to login
    
    // Clear localStorage to ensure clean state
    await page.goto('/login');
    await page.waitForTimeout(500);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
  });

  test('LOGOUT_CLEANUP: User can logout and caches are cleared', async ({ page }) => {
    // Authenticate
    await page.goto('/login');
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: /Fast-track trusted browser/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    // Find and click logout
    const logoutBtn = page.getByRole('button', { name: /Logout/i });
    await expect(logoutBtn).toBeVisible();
    await logoutBtn.click();

    // Should redirect to login or at least unmount dashboard 
    // And if we try to go to dashboard again, it should redirect to login
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
  });

  test('HYDRATION_REGRESSION: Authenticated route remains authorized on browser refresh', async ({ page }) => {
    await page.goto('/login');
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: /Fast-track trusted browser/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    
    // Refresh the page
    await page.reload();
    await page.waitForTimeout(1000); // Wait for hydration
    
    // Ensure we are STILL on dashboard and did not redirect to login
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.locator('text=Good evening').first()).toBeVisible();
  });

  test('HYDRATION_REGRESSION: Unauthenticated route access correctly redirects to /login', async ({ page }) => {
    // Clear localStorage to ensure clean state
    await page.goto('/login');
    await page.waitForTimeout(500);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    
    // Navigate directly to an owner route
    await page.goto('/rooms');
    
    // Should bounce to login once mounted
    await page.waitForURL(/\/login/);
    await expect(page).toHaveURL(/\/login/);
  });
});
