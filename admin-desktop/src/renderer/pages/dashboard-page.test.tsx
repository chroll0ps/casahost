import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';

import { createRouteObjects } from '../app/routes';
import { useDashboardQuery } from '../hooks/use-platform-queries';
import { mockDashboardSnapshot } from '../repositories/mock/mock-dashboard-fixture';
import { DashboardPage } from './dashboard-page';

vi.mock('../hooks/use-platform-queries', () => ({ useDashboardQuery: vi.fn() }));

const mockedUseDashboardQuery = vi.mocked(useDashboardQuery);

function queryResult(overrides: Record<string, unknown> = {}) {
  return {
    isPending: false,
    isError: false,
    data: mockDashboardSnapshot,
    error: null,
    refetch: vi.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useDashboardQuery>;
}

function renderDashboard() {
  return render(<MemoryRouter initialEntries={['/admin/dashboard']}><DashboardPage /></MemoryRouter>);
}

describe('executive overview dashboard', () => {
  beforeEach(() => mockedUseDashboardQuery.mockReturnValue(queryResult()));

  it('renders a dedicated loading state', () => {
    mockedUseDashboardQuery.mockReturnValue(queryResult({ isPending: true, data: undefined }));
    renderDashboard();
    expect(screen.getByRole('heading', { name: 'Preparing executive overview' })).toBeVisible();
    expect(screen.getByLabelText('Loading executive dashboard')).toBeVisible();
  });

  it('renders repository-driven KPIs, properties, and operational context', () => {
    renderDashboard();
    expect(screen.getByRole('heading', { name: 'Executive Overview' })).toBeVisible();
    expect(screen.getAllByText('128')).toHaveLength(2);
    expect(within(screen.getByRole('table')).getByText('Villa Noor')).toBeVisible();
    expect(screen.getByRole('complementary', { name: 'Operational context' })).toHaveTextContent('Villa Sapphire');
  });

  it('shows the query error and retries', async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    mockedUseDashboardQuery.mockReturnValue(queryResult({ isError: true, data: undefined, error: new Error('Operations gateway offline.'), refetch }));
    renderDashboard();
    expect(screen.getByRole('alert')).toHaveTextContent('Operations gateway offline.');
    await user.click(screen.getByRole('button', { name: 'Retry dashboard' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('changes the operational analytics series from the tab control', async () => {
    const user = userEvent.setup();
    renderDashboard();
    await user.click(screen.getByRole('tab', { name: 'Occupancy' }));
    expect(screen.getByRole('tab', { name: 'Occupancy' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('img', { name: /Occupancy chart/ })).toBeVisible();
  });

  it('filters the Houses & Clients table locally', async () => {
    const user = userEvent.setup();
    renderDashboard();
    const table = screen.getByRole('table');
    await user.type(screen.getByPlaceholderText('Search villas or clients…'), 'Oceanic');
    expect(within(table).getByText('Villa Oceanic')).toBeVisible();
    expect(within(table).queryByText('Villa Noor')).not.toBeInTheDocument();
  });

  it('switches energy periods with truthful labels, values, and comparison summary', async () => {
    const user = userEvent.setup();
    renderDashboard();

    expect(screen.getByRole('img', { name: 'Energy usage grouped bar chart for This Week and Last Week' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Energy period: This Week. Show Last Week' }));

    expect(screen.getByRole('img', { name: 'Energy usage grouped bar chart for Last Week and Two Weeks Ago' })).toBeVisible();
    expect(screen.getByText('3.67')).toBeVisible();
  });

  it('exposes all operational context through an accessible responsive drawer', async () => {
    const user = userEvent.setup();
    renderDashboard();
    const toggle = screen.getByRole('button', { name: 'Open operational context' });

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const dialog = screen.getByRole('dialog', { name: 'Operational context' });
    const close = screen.getByRole('button', { name: 'Close operational context' });
    const last = within(dialog).getByRole('button', { name: /View System Status/ });
    expect(dialog).toHaveTextContent('Upcoming Activations');
    expect(dialog).toHaveTextContent('Live Operations');
    expect(dialog).toHaveTextContent('System Health');
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(last).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(last).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveFocus();
  });

  it('integrates the real dashboard at /admin/dashboard', async () => {
    const router = createMemoryRouter(createRouteObjects(), { initialEntries: ['/admin/dashboard'] });
    render(<RouterProvider router={router} />);
    expect(await screen.findByRole('heading', { name: 'Executive Overview' })).toBeVisible();
  });
});
