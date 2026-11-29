import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';

import { useApplicationPlatform } from '../hooks/use-application-platform';
import { usePropertyDetailsQuery } from '../hooks/use-platform-queries';
import { findMockPropertyDetailsSnapshot } from '../repositories/mock/mock-property-details-fixture';
import { PropertyDetailsPage } from './property-details-page';

vi.mock('../hooks/use-platform-queries', () => ({ usePropertyDetailsQuery: vi.fn() }));
vi.mock('../hooks/use-application-platform', () => ({ useApplicationPlatform: vi.fn() }));

const mockedQuery = vi.mocked(usePropertyDetailsQuery);
const mockedPlatform = vi.mocked(useApplicationPlatform);
const oceanic = findMockPropertyDetailsSnapshot('oceanic')!;
const noor = findMockPropertyDetailsSnapshot('house-villa-noor')!;
const restartGateway = vi.fn().mockResolvedValue({ accepted: true, message: 'Gateway restart safely queued through the backend service boundary.' });
const runDiagnostics = vi.fn().mockResolvedValue({ accepted: true, message: 'Property diagnostics completed. All reachable equipment is healthy.' });

function queryResult(overrides: Record<string, unknown> = {}) {
  return { isPending: false, isError: false, data: oceanic, error: null, refetch: vi.fn(), ...overrides } as unknown as ReturnType<typeof usePropertyDetailsQuery>;
}

function renderProperty(path = '/admin/housings/oceanic') {
  const router = createMemoryRouter([{ path: '/admin/housings/:houseId', element: <PropertyDetailsPage /> }], { initialEntries: [path] });
  return render(<RouterProvider router={router} />);
}

describe('property details and installed equipment', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedQuery.mockReturnValue(queryResult());
    mockedPlatform.mockReturnValue({ services: { propertyDetails: { restartGateway, runDiagnostics } } } as unknown as ReturnType<typeof useApplicationPlatform>);
  });

  it('renders loading, repository error/retry, not-found, and successful states', async () => {
    const user = userEvent.setup();
    mockedQuery.mockReturnValue(queryResult({ isPending: true, data: undefined }));
    const loading = renderProperty();
    expect(screen.getByRole('heading', { name: 'Preparing property details' })).toBeVisible();
    loading.unmount();

    const refetch = vi.fn();
    mockedQuery.mockReturnValue(queryResult({ isError: true, data: undefined, error: new Error('Operations service unavailable.'), refetch }));
    const error = renderProperty();
    expect(screen.getByRole('alert')).toHaveTextContent('Operations service unavailable.');
    await user.click(screen.getByRole('button', { name: 'Retry property' }));
    expect(refetch).toHaveBeenCalledOnce();
    error.unmount();

    mockedQuery.mockReturnValue(queryResult({ isError: true, data: undefined, error: new Error('Property details were not found.') }));
    const missing = renderProperty('/admin/housings/invalid-property');
    expect(screen.getByRole('heading', { name: 'Property not found' })).toBeVisible();
    missing.unmount();

    mockedQuery.mockReturnValue(queryResult());
    renderProperty();
    expect(screen.getByRole('heading', { name: 'Villa Oceanic' })).toBeVisible();
  });

  it('uses the route parameter and renders repository-driven identity, KPI, and right rail data', () => {
    mockedQuery.mockImplementation((houseId) => queryResult({ data: houseId === 'house-villa-noor' ? noor : oceanic }));
    renderProperty('/admin/housings/house-villa-noor');
    expect(mockedQuery).toHaveBeenCalledWith('house-villa-noor');
    expect(screen.getByRole('heading', { name: 'Villa Noor' })).toBeVisible();
    expect(screen.getByText('VH-0018')).toBeVisible();
    expect(screen.getByLabelText('Property key performance indicators')).toHaveTextContent('42');
    const rail = screen.getByRole('complementary', { name: 'Property operational context' });
    expect(rail).toHaveTextContent('Fatima Zahra');
    expect(rail).toHaveTextContent('96%');
  });

  it('supports arrow-key tabs and exposes actual chart values', async () => {
    const user = userEvent.setup();
    renderProperty();
    expect(screen.getByRole('img', { name: /Villa Oceanic energy usage.*Mon: this week 16 kWh, last week 29 kWh/ })).toBeVisible();
    const overview = screen.getByRole('tab', { name: 'Overview' });
    overview.focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Telemetry' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Live Telemetry' })).toBeVisible();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('heading', { name: 'Rooms & Installed Equipment' })).toBeVisible();
  });

  it('keeps catalog, inventory, installed instance, and owner permissions distinct without secrets', async () => {
    const user = userEvent.setup();
    renderProperty();
    await user.click(screen.getByRole('tab', { name: 'Rooms' }));
    expect(screen.getByText('4 traceability records shown')).toBeVisible();
    expect(screen.getByText('Floor 2 · 2 connected endpoints')).toBeVisible();
    expect(screen.getByText(/Room totals cover all connected endpoints.*table lists the 4 installed instances/)).toBeVisible();
    const table = screen.getByRole('table', { name: 'Installed equipment table' });
    expect(table).toHaveTextContent('Master Suite AC');
    expect(table).toHaveTextContent('AC Controller · CH-AC300');
    expect(table).toHaveTextContent('READ ONLY');
    expect(table).toHaveTextContent('DENIED');
    expect(table).toHaveTextContent('Set temperature');
    expect(table).toHaveTextContent('None');
    await user.click(within(table).getAllByText('Details')[0]!);
    expect(table).toHaveTextContent('catalog-ac');
    expect(table).toHaveTextContent('Serial AC-0001');
    expect(table).toHaveTextContent('device-ac-ms-001');
    expect(table).toHaveTextContent('SET_TEMPERATURE');
    expect(document.body.textContent).not.toMatch(/mqtt|broker password|service-role|device secret/i);
  });

  it('reports clipboard success and graceful failure', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const result = renderProperty();
    await user.click(screen.getByRole('button', { name: 'Copy property code VH-0021' }));
    expect(writeText).toHaveBeenCalledWith('VH-0021');
    expect(await screen.findByRole('status')).toHaveTextContent('Property code VH-0021 copied.');
    result.unmount();

    writeText.mockRejectedValueOnce(new Error('denied'));
    renderProperty();
    await user.click(screen.getByRole('button', { name: 'Copy property code VH-0021' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Could not copy VH-0021');
  });

  it('confirms gateway restart and routes it through the property service', async () => {
    const user = userEvent.setup();
    renderProperty();
    await user.click(screen.getByRole('button', { name: 'Restart Gateway' }));
    const dialog = screen.getByRole('dialog', { name: 'Restart property gateway?' });
    expect(dialog).toHaveTextContent('never connects directly');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    expect(restartGateway).toHaveBeenCalledWith('house-villa-oceanic');
    expect(await screen.findByRole('status')).toHaveTextContent('safely queued');
  });

  it('traps context focus, closes on Escape, and restores the trigger', async () => {
    const user = userEvent.setup();
    renderProperty();
    const opener = screen.getByRole('button', { name: 'Open property operational context' });
    await user.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Property operational context' });
    const close = within(dialog).getByRole('button', { name: 'Close property operational context' });
    const last = within(dialog).getByRole('button', { name: /View Readiness Report/ });
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(last).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(opener).toHaveFocus();
  });

  it('manages mobile navigation focus, Escape, and restoration', async () => {
    const user = userEvent.setup();
    renderProperty();
    const opener = screen.getByRole('button', { name: 'Open navigation' });
    await user.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Primary navigation menu' });
    const close = within(dialog).getByRole('button', { name: 'Close navigation' });
    const last = within(dialog).getByRole('button', { name: /Collapse/ });
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(last).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(opener).toHaveFocus();
  });
});
