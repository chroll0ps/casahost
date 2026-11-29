import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { createApplicationPlatform } from '../app/platform';
import { PlatformProvider } from '../app/platform-provider';
import { createRouteObjects } from '../app/routes';
import { createMockDeviceInventoryDashboardStore } from '../repositories/mock/mock-device-inventory-dashboard-fixture';

function renderInventory(configure?: (platform: ReturnType<typeof createApplicationPlatform>) => void) {
  const platform = createApplicationPlatform({ useMockApi: true, enableMockRealtime: true, apiUrl: 'http://localhost:8080' });
  configure?.(platform);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter(createRouteObjects(), { initialEntries: ['/admin/devices'] });
  return { platform, ...render(<QueryClientProvider client={client}><PlatformProvider platform={platform}><RouterProvider router={router} /></PlatformProvider></QueryClientProvider>) };
}

describe('IoT device catalog and inventory page', () => {
  it('renders all supported models, traceable aggregates and metadata details', async () => {
    const user = userEvent.setup(); renderInventory();
    expect((await screen.findAllByRole('heading', { name: 'Device Inventory' }, { timeout: 10000 })).length).toBeGreaterThan(0);
    expect((await screen.findAllByText('Smart Door Lock'))[0]).toBeVisible(); expect(screen.getAllByText('Gateway Hub')[0]).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'View Smart Door Lock details' }));
    await user.click(screen.getByRole('menuitem', { name: 'View details' }));
    const details = screen.getByRole('dialog', { name: 'Smart Door Lock' });
    expect(details).toHaveTextContent('CH-DL100'); expect(details).toHaveTextContent('CRITICAL sensitivity'); expect(details).toHaveTextContent('LOCK'); expect(details).toHaveTextContent('UNLOCK'); expect(details).toHaveTextContent('Serialized physical units');
    expect(document.body.textContent).not.toMatch(/mqtt credential|service-role|database password|device secret/i);
  });

  it('combines category, condition and search filters and shows a truthful empty state', async () => {
    const user = userEvent.setup(); renderInventory(); await screen.findAllByText('Smart Door Lock');
    await user.selectOptions(screen.getAllByLabelText('Device category filter')[0]!, 'SAFETY');
    await user.selectOptions(screen.getAllByLabelText('Stock condition filter')[0]!, 'NEW');
    await user.type(screen.getByLabelText('Search hardware inventory'), 'Smoke Detector');
    expect((await screen.findAllByText('Smoke Detector'))[0]).toBeVisible(); expect(within(screen.getByRole('region', { name: 'Device inventory table' })).queryByText('Smart Door Lock')).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText('Search hardware inventory')); await user.type(screen.getByLabelText('Search hardware inventory'), 'missing serial');
    expect(await screen.findByRole('heading', { name: 'No inventory matches these filters' })).toBeVisible();
  });

  it('validates, normalizes and registers warehouse hardware with duplicate conflict focus', async () => {
    const user = userEvent.setup(); renderInventory(); await screen.findAllByText('Smart Door Lock');
    await user.click(screen.getByRole('button', { name: 'Add Hardware Asset' }));
    const dialog = screen.getByRole('dialog', { name: 'Add Hardware Asset' });
    await user.click(within(dialog).getByRole('button', { name: 'Save Asset' })); expect(await within(dialog).findByText('Choose a supported model.')).toBeVisible();
    await user.selectOptions(within(dialog).getAllByRole('combobox')[1]!, 'model-1'); const serial = within(dialog).getByPlaceholderText('Example: RPI-0044'); await user.type(serial, 'DL100-01001'); await user.click(within(dialog).getByRole('button', { name: 'Save Asset' }));
    expect(await within(dialog).findByText(/already exists/)).toBeVisible(); expect(serial).toHaveFocus();
    await user.clear(serial); await user.type(serial, 'new-unit-777'); await user.click(within(dialog).getByRole('button', { name: 'Save Asset' }));
    expect(await screen.findByRole('status')).toHaveTextContent('NEW-UNIT-777 registered as warehouse hardware');
  });

  it('reserves and releases stock while preserving the permission boundary', async () => {
    const user = userEvent.setup(); renderInventory(); await screen.findAllByText('Smart Door Lock');
    await user.click(screen.getByRole('button', { name: 'View Smart Door Lock details' })); await user.click(screen.getByRole('menuitem', { name: 'View details' })); const details = screen.getByRole('dialog', { name: 'Smart Door Lock' });
    const availableMetric = () => Number(document.querySelector('.inventory-kpis article:first-child strong')?.textContent);
    const reserveButton = within(details).getAllByRole('button', { name: 'Reserve' })[0]!; const targetSerial = reserveButton.closest('article')?.querySelector('strong')?.textContent ?? '';
    const targetUnit = () => within(details).getByText(targetSerial).closest('article')!;
    const availableBefore = availableMetric(); await user.click(reserveButton);
    const reserve = screen.getByRole('dialog', { name: 'Reserve device unit' }); await user.click(within(reserve).getByRole('button', { name: 'Reserve unit' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Owner command permissions remain unchanged');
    expect(await within(targetUnit()).findByText('Reserved')).toBeVisible(); expect(within(targetUnit()).getByRole('button', { name: 'Release reservation' })).toBeVisible();
    expect(availableMetric()).toBe(availableBefore - 1);
    await user.click(within(targetUnit()).getByRole('button', { name: 'Release reservation' })); const confirmation = screen.getByRole('dialog', { name: 'Release reservation?' }); await user.click(within(confirmation).getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByRole('status')).toHaveTextContent(targetSerial); expect(screen.getByRole('status')).toHaveTextContent('Owner permissions remain'); expect(await within(targetUnit()).findByRole('button', { name: 'Reserve' })).toBeVisible();
    expect(availableMetric()).toBe(availableBefore);
  });

  it('propagates attention state in the open drawer and exposes the complete status summary', async () => {
    const user = userEvent.setup(); renderInventory(); await screen.findAllByText('Smart Door Lock'); await user.click(screen.getByRole('button', { name: 'View Smart Door Lock details' })); await user.click(screen.getByRole('menuitem', { name: 'View details' })); const details = screen.getByRole('dialog', { name: 'Smart Door Lock' });
    await user.click(within(details).getAllByRole('button', { name: 'Mark attention' })[0]!); const confirmation = screen.getByRole('dialog', { name: 'Mark device for attention?' }); await user.click(within(confirmation).getByRole('button', { name: 'Confirm' }));
    expect(await within(details).findByText('Maintenance')).toBeVisible(); expect(screen.getByRole('status')).toHaveTextContent(/^DL100-\d+ moved to Attention/); expect(screen.getByRole('status')).not.toHaveTextContent('undefined'); expect(within(details).queryByRole('button', { name: 'Reserve' })).not.toBeInTheDocument();
    await user.click(within(details).getByRole('button', { name: 'Close drawer' }));
    expect(screen.getByRole('region', { name: 'Device Status Distribution this month: In Stock 8, Reserved 17, Installed 13, Maintenance 5, RMA 1, Retired 0' })).toBeVisible();
  });

  it('renders loading, error/retry and a repository-driven true-empty inventory state', async () => {
    const loading = renderInventory((platform) => platform.mock?.scenario.configure({ latencyMs: 40 })); expect(screen.getByLabelText('Loading device inventory')).toBeVisible(); await screen.findAllByText('Smart Door Lock'); loading.unmount();
    const failing = renderInventory((platform) => platform.mock?.scenario.configure({ failureMode: 'ALWAYS', failureMessage: 'Inventory service offline.' })); expect(await screen.findByRole('alert')).toHaveTextContent('Inventory service offline.'); failing.platform.mock?.scenario.configure({ failureMode: 'NONE' }); await userEvent.click(screen.getByRole('button', { name: 'Retry inventory' })); expect((await screen.findAllByText('Smart Door Lock'))[0]).toBeVisible(); failing.unmount();
    const emptyStore = createMockDeviceInventoryDashboardStore('EMPTY'); renderInventory((platform) => { Object.assign(platform.repositories.deviceInventoryDashboard, { getSnapshot: (filters: Parameters<typeof emptyStore.getSnapshot>[0]) => Promise.resolve(emptyStore.getSnapshot(filters)) }); });
    expect(await screen.findByRole('heading', { name: 'Inventory is empty' })).toBeVisible(); expect(screen.getByRole('button', { name: 'Add first hardware asset' })).toBeVisible();
  });
});
