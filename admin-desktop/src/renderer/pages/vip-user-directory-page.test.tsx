import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { createApplicationPlatform } from '../app/platform';
import { PlatformProvider } from '../app/platform-provider';
import { createRouteObjects } from '../app/routes';

function renderDirectory(configure?: (platform: ReturnType<typeof createApplicationPlatform>) => void) {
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
  const router = createMemoryRouter(createRouteObjects(), { initialEntries: ['/admin/users'] });

  return {
    platform,
    ...render(
      <QueryClientProvider client={client}>
        <PlatformProvider platform={platform}>
          <RouterProvider router={router} />
        </PlatformProvider>
      </QueryClientProvider>,
    ),
  };
}

describe('VIPUserDirectoryPage', () => {
  it('renders loading, error, and retry states', async () => {
    const loading = renderDirectory((platform) => platform.mock?.scenario.configure({ latencyMs: 60 }));
    expect(screen.getByLabelText('Loading VIP user directory')).toBeVisible();
    await screen.findAllByText('Fatima Zahra');
    loading.unmount();

    const failing = renderDirectory((platform) =>
      platform.mock?.scenario.configure({ failureMode: 'ALWAYS', failureMessage: 'Directory gateway offline.' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Directory gateway offline.');
    failing.platform.mock?.scenario.configure({ failureMode: 'NONE' });
    await userEvent.click(screen.getByRole('button', { name: 'Retry directory' }));
    expect((await screen.findAllByText('Fatima Zahra'))[0]).toBeVisible();
    failing.unmount();
  });

  it('renders the 4 KPI cards matching the design reference', async () => {
    renderDirectory();
    await screen.findAllByText('Fatima Zahra');

    const kpiSection = screen.getByLabelText('Directory key performance indicators');
    expect(within(kpiSection).getByText('Total Users')).toBeVisible();
    expect(within(kpiSection).getByText('512')).toBeVisible();

    expect(within(kpiSection).getByText('VIP Owners')).toBeVisible();
    expect(within(kpiSection).getByText('86')).toBeVisible();

    expect(within(kpiSection).getByText('Active Sessions')).toBeVisible();
    expect(within(kpiSection).getByText('132')).toBeVisible();

    expect(within(kpiSection).getByText('Temporary Guest Keys')).toBeVisible();
    expect(within(kpiSection).getByText('28')).toBeVisible();
  });

  it('renders all directory users, roles, properties, and device counts', async () => {
    renderDirectory();
    await screen.findAllByText('Fatima Zahra');

    const table = screen.getByRole('table');
    expect(within(table).getByText('Fatima Zahra')).toBeVisible();
    expect(within(table).getByText('fatima.zahra@example.com')).toBeVisible();
    expect(within(table).getAllByText('VIP Owner')[0]).toBeVisible();
    expect(within(table).getAllByText('Villa Noor')[0]).toBeVisible();
    expect(within(table).getAllByText('3')[0]).toBeVisible();
    expect(within(table).getAllByText('Activated')[0]).toBeVisible();

    expect(within(table).getByText('Youssef Benkirane')).toBeVisible();
    expect(within(table).getAllByText('Estate Director')[0]).toBeVisible();
    expect(within(table).getAllByText('Villa Oceanic')[0]).toBeVisible();

    expect(within(table).getByText('Sara El Mansouri')).toBeVisible();
    expect(within(table).getByText('Guest')).toBeVisible();
  });

  it('filters table rows when selecting role tabs', async () => {
    const user = userEvent.setup();
    renderDirectory();
    await screen.findAllByText('Fatima Zahra');

    const table = screen.getByRole('table');
    expect(within(table).getByText('Fatima Zahra')).toBeVisible();
    expect(within(table).getByText('Youssef Benkirane')).toBeVisible();

    // Click VIP Owners tab
    await user.click(screen.getByRole('tab', { name: 'VIP Owners' }));
    expect(within(table).getByText('Fatima Zahra')).toBeVisible();
    expect(within(table).queryByText('Youssef Benkirane')).not.toBeInTheDocument();

    // Click Estate Directors tab
    await user.click(screen.getByRole('tab', { name: 'Estate Directors' }));
    expect(within(table).getByText('Youssef Benkirane')).toBeVisible();
    expect(within(table).queryByText('Fatima Zahra')).not.toBeInTheDocument();
  });

  it('filters table rows by property dropdown and search input', async () => {
    const user = userEvent.setup();
    renderDirectory();
    await screen.findAllByText('Fatima Zahra');

    const table = screen.getByRole('table');

    // Filter by property
    await user.selectOptions(screen.getByLabelText('Filter by assigned property'), 'villa-azure');
    expect(within(table).getByText('Karim Bennani')).toBeVisible();
    expect(within(table).queryByText('Fatima Zahra')).not.toBeInTheDocument();

    // Reset property and search
    await user.selectOptions(screen.getByLabelText('Filter by assigned property'), 'ALL');
    await user.type(screen.getByLabelText('Search users'), 'Amina');
    expect(within(table).getByText('Amina El Idrissi')).toBeVisible();
    expect(within(table).queryByText('Karim Bennani')).not.toBeInTheDocument();
  });

  it('renders right rail with Recent Access Activity and New Client Enrollments', async () => {
    renderDirectory();
    await screen.findAllByText('Fatima Zahra');

    const rail = screen.getByLabelText('Operational user context');
    expect(within(rail).getByRole('heading', { name: 'Recent Access Activity' })).toBeVisible();
    expect(within(rail).getByText('Accessed Villa Noor')).toBeVisible();
    expect(within(rail).getByRole('heading', { name: 'New Client Enrollments' })).toBeVisible();
    expect(within(rail).getByText('Nadia Cherkaoui')).toBeVisible();
  });

  it('opens and cancels Add New User dialog with full validation', async () => {
    const user = userEvent.setup();
    renderDirectory();
    await screen.findAllByText('Fatima Zahra');

    const addButton = screen.getByRole('button', { name: /Add New User/ });
    await user.click(addButton);

    expect(screen.getByRole('heading', { name: 'Add New Directory User' })).toBeVisible();

    // Try submitting empty
    await user.click(screen.getByRole('button', { name: 'Create User' }));
    expect(await screen.findByText('Name must be at least 2 characters.')).toBeVisible();

    // Close modal
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('heading', { name: 'Add New Directory User' })).not.toBeInTheDocument();
  });
});
