import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';

import { createRouteObjects } from '../app/routes';
import { useHousingsPortfolioQuery } from '../hooks/use-platform-queries';
import { mockHousingsPortfolioSnapshot } from '../repositories/mock/mock-housings-portfolio-fixture';
import { HousingsPortfolioPage } from './housings-portfolio-page';

vi.mock('../hooks/use-platform-queries', () => ({
  useDashboardQuery: vi.fn(),
  useHousingsPortfolioQuery: vi.fn(),
  usePropertyOnboardingConfigurationQuery: vi.fn(() => ({
    isPending: false,
    isError: false,
    data: { owners: [{ id: 'user-karim-bennani', displayName: 'Karim Bennani' }], cities: ['Tangier'] },
    error: null,
    refetch: vi.fn(),
  })),
}));

const mockedUsePortfolioQuery = vi.mocked(useHousingsPortfolioQuery);

function queryResult(overrides: Record<string, unknown> = {}) {
  return {
    isPending: false,
    isError: false,
    data: mockHousingsPortfolioSnapshot,
    error: null,
    refetch: vi.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useHousingsPortfolioQuery>;
}

function renderPortfolio() {
  return render(<MemoryRouter initialEntries={['/admin/housings']}><HousingsPortfolioPage /></MemoryRouter>);
}

describe('villas and housings portfolio', () => {
  beforeEach(() => mockedUsePortfolioQuery.mockReturnValue(queryResult()));

  it('renders loading, error/retry, and empty states', async () => {
    const user = userEvent.setup();
    mockedUsePortfolioQuery.mockReturnValue(queryResult({ isPending: true, data: undefined }));
    const loading = renderPortfolio();
    expect(screen.getByRole('heading', { name: 'Preparing villas portfolio' })).toBeVisible();
    loading.unmount();

    const refetch = vi.fn();
    mockedUsePortfolioQuery.mockReturnValue(queryResult({ isError: true, data: undefined, error: new Error('Portfolio gateway offline.'), refetch }));
    const error = renderPortfolio();
    expect(screen.getByRole('alert')).toHaveTextContent('Portfolio gateway offline.');
    await user.click(screen.getByRole('button', { name: 'Retry portfolio' }));
    expect(refetch).toHaveBeenCalledTimes(1);
    error.unmount();

    mockedUsePortfolioQuery.mockReturnValue(queryResult({ data: { ...mockHousingsPortfolioSnapshot, featuredProperties: [], portfolioRows: [] } }));
    renderPortfolio();
    expect(screen.getByRole('heading', { name: 'No villas in the portfolio' })).toBeVisible();
  });

  it('renders the repository-backed Oceanic property and portfolio table', () => {
    renderPortfolio();
    expect(screen.getByRole('heading', { name: 'Villas / Housings' })).toBeVisible();
    expect(screen.getByLabelText('Live property intelligence for Villa Oceanic')).toHaveTextContent('VH-0021');
    expect(screen.getByLabelText('Live property intelligence for Villa Oceanic')).toHaveTextContent('76%');
    expect(within(screen.getByRole('table')).getByText('Villa Noor')).toBeVisible();
  });

  it('updates identity, telemetry, charts, contract, maintenance, and events when selection changes', async () => {
    const user = userEvent.setup();
    renderPortfolio();
    await user.click(screen.getByRole('option', { name: /Villa Atlas View/ }));
    const intelligence = screen.getByLabelText('Live property intelligence for Villa Atlas View');
    expect(intelligence).toHaveTextContent('VH-0033');
    expect(intelligence).toHaveTextContent('92%');
    expect(screen.getByRole('img', { name: /Villa Atlas View energy usage.*Mon: This Week 534 kWh, Last Week 665 kWh/ })).toBeVisible();
    expect(screen.getByRole('img', { name: /Villa Atlas View indoor temperature.*Mon: Living Room 25°C, Bedrooms 23°C/ })).toBeVisible();
    const context = screen.getByRole('complementary', { name: 'Property operational context' });
    expect(context).toHaveTextContent('Feb 04, 2024');
    expect(context).toHaveTextContent('AC System Service');
    expect(context).toHaveTextContent('Villa Atlas View');
  });

  it('supports carousel arrows and keyboard selection', async () => {
    const user = userEvent.setup();
    renderPortfolio();
    const oceanic = screen.getByRole('option', { name: /Villa Oceanic/ });
    oceanic.focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('option', { name: /Villa Atlas View/ })).toHaveAttribute('aria-selected', 'true');
    await user.click(screen.getByRole('button', { name: 'Select previous featured villa' }));
    expect(oceanic).toHaveAttribute('aria-selected', 'true');
  });

  it('combines status tabs, location, status, alerts, and search filters', async () => {
    const user = userEvent.setup();
    renderPortfolio();
    const table = screen.getByRole('table');
    await user.selectOptions(screen.getByLabelText('Filter by location'), 'Marrakech');
    await user.selectOptions(screen.getByLabelText('Filter by status'), 'LIVE');
    await user.type(screen.getByPlaceholderText('Search villas…'), 'Atlas');
    expect(within(table).getByText('Villa Atlas View')).toBeVisible();
    expect(within(table).queryByText('Villa Noor')).not.toBeInTheDocument();

    await user.clear(screen.getByPlaceholderText('Search villas…'));
    await user.click(screen.getByRole('button', { name: /More Filters/ }));
    expect(within(table).queryByText('Villa Atlas View')).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'In Setup (6)' }));
    await user.selectOptions(screen.getByLabelText('Filter by location'), 'Tangier');
    await user.selectOptions(screen.getByLabelText('Filter by status'), 'IN_SETUP');
    await user.click(screen.getByRole('button', { name: /More Filters/ }));
    expect(within(table).getByText('Villa Azure')).toBeVisible();
  });

  it('navigates from Onboard Property and integrates at /admin/housings', async () => {
    const user = userEvent.setup();
    const router = createMemoryRouter(createRouteObjects(), { initialEntries: ['/admin/housings'] });
    render(<RouterProvider router={router} />);
    expect(await screen.findByRole('heading', { name: 'Villas / Housings' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: /Onboard Property/ }));
    expect(await screen.findByRole('heading', { name: 'Property Profile' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Define Rooms & Spaces' })).toBeVisible();
  });

  it('traps context focus, closes on Escape, and restores the trigger', async () => {
    const user = userEvent.setup();
    renderPortfolio();
    const opener = screen.getByRole('button', { name: 'Open property operational context' });
    await user.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Property operational context' });
    const close = screen.getByRole('button', { name: 'Close property operational context' });
    const last = within(dialog).getAllByRole('button', { name: 'View all' }).at(-1);
    expect(last).toBeDefined();
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(last!).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(opener).toHaveFocus();
  });

  it('fully manages mobile navigation focus, Escape, state, and trigger restoration', async () => {
    const user = userEvent.setup();
    renderPortfolio();
    const opener = screen.getByRole('button', { name: 'Open navigation' });
    await user.click(opener);
    expect(opener).toHaveAttribute('aria-expanded', 'true');
    const dialog = screen.getByRole('dialog', { name: 'Primary navigation menu' });
    const close = within(dialog).getByRole('button', { name: 'Close navigation' });
    const last = within(dialog).getByRole('button', { name: /Collapse/ });
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(last).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(opener).toHaveAttribute('aria-expanded', 'false');
    expect(opener).toHaveFocus();
  });

  it('keeps all portfolio filters available in a focus-managed mobile sheet', async () => {
    const user = userEvent.setup();
    renderPortfolio();
    const opener = screen.getByRole('button', { name: 'Open portfolio filters' });
    await user.click(opener);
    expect(opener).toHaveAttribute('aria-expanded', 'true');
    const dialog = screen.getByRole('dialog', { name: 'Portfolio filters' });
    const close = within(dialog).getByRole('button', { name: 'Close portfolio filters' });
    expect(close).toHaveFocus();
    await user.selectOptions(within(dialog).getByLabelText('Mobile filter by location'), 'Casablanca');
    await user.selectOptions(within(dialog).getByLabelText('Mobile filter by owner'), 'Youssef Benkirane');
    await user.selectOptions(within(dialog).getByLabelText('Mobile filter by status'), 'LIVE');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Show properties with alerts only' }));
    await user.click(within(dialog).getByRole('button', { name: 'Apply Filters' }));
    expect(opener).toHaveAccessibleName('Open portfolio filters, 4 active');
    expect(opener).toHaveFocus();
    const table = screen.getByRole('table');
    expect(within(table).getByText('Villa Oceanic')).toBeVisible();
    expect(within(table).queryByText('Villa Noor')).not.toBeInTheDocument();

    await user.click(opener);
    await user.keyboard('{Escape}');
    expect(opener).toHaveAttribute('aria-expanded', 'false');
    expect(opener).toHaveFocus();
  });
});
