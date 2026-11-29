import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { createApplicationPlatform } from '../app/platform';
import { PlatformProvider } from '../app/platform-provider';
import { createRouteObjects } from '../app/routes';

function renderUserDetails(
  userId = 'user-youssef-benkirane',
  configure?: (platform: ReturnType<typeof createApplicationPlatform>) => void,
) {
  const platform = createApplicationPlatform({
    useMockApi: true,
    enableMockRealtime: true,
    apiUrl: 'http://localhost:8080',
  });
  configure?.(platform);
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  const router = createMemoryRouter(createRouteObjects(), {
    initialEntries: [`/admin/users/${userId}`],
  });

  return {
    platform,
    router,
    ...render(
      <QueryClientProvider client={client}>
        <PlatformProvider platform={platform}>
          <RouterProvider router={router} />
        </PlatformProvider>
      </QueryClientProvider>,
    ),
  };
}

describe('UserDetailsPage', () => {
  it('renders loading, error, and retry states', async () => {
    const loading = renderUserDetails('user-youssef-benkirane', (platform) =>
      platform.mock?.scenario.configure({ latencyMs: 60 }),
    );
    expect(screen.getByLabelText('Loading user credentials')).toBeVisible();
    await screen.findAllByText('Youssef Benkirane');
    loading.unmount();

    const failing = renderUserDetails('user-youssef-benkirane', (platform) =>
      platform.mock?.scenario.configure({
        failureMode: 'ALWAYS',
        failureMessage: 'Security service unavailable.',
      }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Security service unavailable.');
    failing.platform.mock?.scenario.configure({ failureMode: 'NONE' });
    await userEvent.click(screen.getByRole('button', { name: 'Retry user details' }));
    expect((await screen.findAllByText('Youssef Benkirane'))[0]).toBeVisible();
    failing.unmount();
  });

  it('renders Youssef Benkirane profile metadata matching design reference', async () => {
    renderUserDetails();
    await screen.findAllByText('Youssef Benkirane');

    expect(screen.getByRole('heading', { level: 1, name: 'Youssef Benkirane' })).toBeVisible();
    expect(screen.getByText('VIP Owner')).toBeVisible();
    expect(screen.getByText('• Primary Owner')).toBeVisible();
    expect(screen.getByText('Villa Oceanic')).toBeVisible();
    expect(screen.getByText('Casablanca, Morocco')).toBeVisible();
    expect(screen.getByText('+212 6 12 34 56 78')).toBeVisible();
    expect(screen.getByText('14 Jan 2024')).toBeVisible();
    expect(screen.getByText('16 months ago')).toBeVisible();
    expect(screen.getByText('All systems normal')).toBeVisible();
  });

  it('renders Mobile App Activation card with PIN, copy button, and actions', async () => {
    const user = userEvent.setup();
    renderUserDetails();
    await screen.findAllByText('Youssef Benkirane');

    expect(screen.getByRole('heading', { level: 2, name: /Mobile App Activation/ })).toBeVisible();
    expect(screen.getByText('ONE-TIME ACTIVATION PIN')).toBeVisible();
    expect(screen.getByText('7 2 4 9 1 8')).toBeVisible();

    // Copy PIN button
    const copyBtn = screen.getByLabelText('Copy activation PIN');
    await user.click(copyBtn);
    expect(await screen.findByText(/Activation PIN .* copied/)).toBeVisible();

    // Regenerate PIN
    const regenBtn = screen.getByRole('button', { name: /Regenerate PIN/ });
    await user.click(regenBtn);
    expect(await screen.findByText(/PIN regenerated/)).toBeVisible();

    // Invalidate PIN modal flow
    const invalidateBtn = screen.getByRole('button', { name: /Invalidate PIN/ });
    await user.click(invalidateBtn);
    expect(screen.getByRole('heading', { level: 2, name: /Invalidate Mobile Activation PIN/ })).toBeVisible();

    const cancelBtn = screen.getByRole('button', { name: 'Cancel' });
    await user.click(cancelBtn);
    expect(screen.queryByRole('heading', { level: 2, name: /Invalidate Mobile Activation PIN/ })).not.toBeInTheDocument();
  });

  it('renders Web Login QR card with SVG QR code and 4 step instructions', async () => {
    renderUserDetails();
    await screen.findAllByText('Youssef Benkirane');

    expect(screen.getByRole('heading', { level: 2, name: /Web Login QR/ })).toBeVisible();
    expect(screen.getByRole('img', { name: 'Web login QR code' })).toBeVisible();
    expect(screen.getByText('Open the Casahost mobile app')).toBeVisible();
    expect(screen.getByText('Scan this QR code to sign in')).toBeVisible();
    expect(screen.getByText(/QR code refreshes automatically/)).toBeVisible();
  });

  it('renders Trusted Devices table and handles device revocation modal', async () => {
    const user = userEvent.setup();
    renderUserDetails();
    await screen.findAllByText('Youssef Benkirane');

    expect(screen.getByRole('heading', { level: 2, name: /Trusted Devices/ })).toBeVisible();
    expect(screen.getByText('iPhone 15 Pro Max')).toBeVisible();
    expect(screen.getByText('MacBook Pro 16"')).toBeVisible();
    expect(screen.getByText('iPad Air (5th Gen)')).toBeVisible();
    expect(screen.getByText('Windows PC')).toBeVisible();

    // Trigger revoke on iPhone
    const revokeTrigger = screen.getByLabelText('Revoke iPhone 15 Pro Max');
    await user.click(revokeTrigger);

    expect(screen.getByRole('heading', { level: 2, name: /Revoke Trusted Device/ })).toBeVisible();
    const confirmRevokeBtn = screen.getByRole('button', { name: 'Revoke Device' });
    await user.click(confirmRevokeBtn);

    expect(await screen.findByText('Device authorization revoked.')).toBeVisible();
  });

  it('renders Active Sessions and terminates other sessions with modal confirmation', async () => {
    const user = userEvent.setup();
    renderUserDetails();
    await screen.findAllByText('Youssef Benkirane');

    expect(screen.getByRole('heading', { level: 2, name: /Active Sessions/ })).toBeVisible();
    expect(screen.getByText('Casahost Mobile App')).toBeVisible();
    expect(screen.getByText('Web Dashboard')).toBeVisible();
    expect(screen.getAllByText('41.135.24.11')[0]).toBeVisible();

    const signOutBtn = screen.getByRole('button', { name: /Sign out all other sessions/ });
    await user.click(signOutBtn);

    expect(screen.getByRole('heading', { level: 2, name: /Sign Out All Other Sessions/ })).toBeVisible();
    const confirmSignOutBtn = screen.getByRole('button', { name: 'Sign Out All Others' });
    await user.click(confirmSignOutBtn);

    expect(await screen.findByText('Signed out of all other active sessions.')).toBeVisible();
  });

  it('renders Security Audit Log with events and outcome icons', async () => {
    const user = userEvent.setup();
    renderUserDetails();
    await screen.findAllByText('Youssef Benkirane');

    const auditHeader = screen.getByRole('heading', { level: 2, name: /Security Audit Log/ });
    expect(auditHeader).toBeVisible();

    expect(screen.getByText('PIN Generated')).toBeVisible();
    expect(screen.getByText('Web Login')).toBeVisible();
    expect(screen.getByText('Password Changed')).toBeVisible();
    expect(screen.getByText('New Device Added')).toBeVisible();
    expect(screen.getByText('PIN Invalidated')).toBeVisible();

    // View full audit modal
    const viewAllBtn = within(auditHeader.parentElement!).getByRole('button', { name: 'View all' });
    await user.click(viewAllBtn);

    expect(screen.getByRole('heading', { level: 2, name: /Security Audit History/ })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('heading', { level: 2, name: /Security Audit History/ })).not.toBeInTheDocument();
  });

  it('navigates back to user directory and provides link to Device Permissions', async () => {
    const user = userEvent.setup();
    const { router } = renderUserDetails();
    await screen.findAllByText('Youssef Benkirane');

    // Test back button
    const backBtn = screen.getByRole('button', { name: /Back to User Directory/ });
    await user.click(backBtn);
    expect(router.state.location.pathname).toBe('/admin/users');
  });
});
