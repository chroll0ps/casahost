import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';

import { createApplicationPlatform } from '../app/platform';
import { PlatformProvider } from '../app/platform-provider';
import { createRouteObjects } from '../app/routes';

function renderRoom(path = '/admin/rooms/room-master-suite') {
  const platform = createApplicationPlatform({ useMockApi: true, enableMockRealtime: true, apiUrl: 'http://localhost:8080' });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter(createRouteObjects(), { initialEntries: [path] });
  return {
    platform, router,
    ...render(<QueryClientProvider client={client}><PlatformProvider platform={platform}><RouterProvider router={router} /></PlatformProvider></QueryClientProvider>),
  };
}

describe('room directory configurator and physical allocation', () => {
  it('resolves the default route and renders parameterized repository snapshots', async () => {
    const first = renderRoom('/admin/housings/house-oceanic/rooms');
    expect(await screen.findByRole('heading', { name: 'Master Suite' }, { timeout: 10000 })).toBeVisible();
    expect(first.router.state.location.pathname).toBe('/admin/housings/house-oceanic/rooms');
    first.unmount();
    renderRoom('/admin/rooms/room-office');
    expect(await screen.findByRole('heading', { name: 'Office' })).toBeVisible();
    expect(screen.getByText('Workspace')).toBeVisible();
    expect(screen.getByLabelText('Room summary and save controls')).toHaveTextContent('24 m²');
  });

  it('renders repository error, retry, and not-found recovery states', async () => {
    const failing = renderRoom();
    failing.platform.mock?.scenario.configure({ failureMode: 'NEXT_REQUEST', failureMessage: 'Room service offline.' });
    await failing.router.navigate('/admin/rooms/room-office');
    expect(await screen.findByRole('alert', {}, { timeout: 10000 })).toHaveTextContent('Room service offline.');
    expect(screen.getByRole('button', { name: 'Retry room' })).toBeVisible();
    failing.unmount();
    renderRoom('/admin/rooms/missing-room');
    expect(await screen.findByRole('heading', { name: 'Room not found' }, { timeout: 10000 })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Open Master Suite' })).toBeVisible();
  });

  it('switches rooms and propagates identity, configuration and counts', async () => {
    const user = userEvent.setup(); renderRoom();
    expect(await screen.findByRole('heading', { name: 'Master Suite' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: /Grand Salon.*10 devices/ }));
    expect(await screen.findByRole('heading', { name: 'Grand Salon' })).toBeVisible();
    expect(screen.getByText('Living Room')).toBeVisible();
    expect(screen.getByLabelText('Temperature')).toHaveValue(23);
    expect(screen.getByLabelText('Room summary and save controls')).toHaveTextContent('68 m²');
  });

  it('validates, saves, discards and confirms dirty room switching', async () => {
    const user = userEvent.setup(); renderRoom();
    await screen.findByRole('heading', { name: 'Master Suite' });
    const temperature = screen.getByLabelText('Temperature');
    await user.clear(temperature); await user.type(temperature, '40'); await user.tab();
    expect(await screen.findByText('Use a target from 16 to 30 °C.')).toBeVisible();
    const saveButton = screen.getByRole('button', { name: /Save All Changes/ });
    await user.click(saveButton);
    expect(await screen.findByRole('status')).toHaveTextContent('Review the highlighted');
    await user.clear(temperature); await user.type(temperature, '23');
    await user.click(saveButton);
    expect(await screen.findByRole('status')).toHaveTextContent('Master Suite configuration saved.');
    expect(saveButton).toBeDisabled();
    await user.clear(temperature); await user.type(temperature, '24');
    await user.click(screen.getByRole('button', { name: 'Discard Changes' }));
    const discard = screen.getByRole('dialog', { name: 'Discard room changes?' });
    await user.click(within(discard).getByRole('button', { name: 'Confirm' }));
    expect(temperature).toHaveValue(23);
    await user.clear(temperature); await user.type(temperature, '25');
    await user.click(screen.getByRole('button', { name: /Grand Salon.*10 devices/ }));
    const switchDialog = screen.getByRole('dialog', { name: 'Switch rooms with unsaved changes?' });
    expect(switchDialog).toHaveTextContent('Grand Salon');
    await user.click(within(switchDialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('heading', { name: 'Master Suite' })).toBeVisible();
  });

  it('shows every required device type, category and explicit owner command example', async () => {
    const user = userEvent.setup(); renderRoom(); await screen.findByRole('heading', { name: 'Master Suite' });
    await user.click(screen.getByRole('tab', { name: /Devices/ }));
    for (const type of ['Smart Thermostat', 'AC Controller', 'Ceiling Light Controller', 'LED Controller', 'Smart Door Lock', 'Motion Detector', 'Presence Sensor', 'Window Contact', 'Water Leak Sensor', 'Smoke Detector', 'Air Quality Monitor', 'Curtain Controller']) expect(screen.getAllByText(type).length).toBeGreaterThan(0);
    for (const category of ['Climate', 'Lighting', 'Security & Sensors', 'Safety', 'Comfort']) expect(screen.getAllByText(category).length).toBeGreaterThan(0);
    expect(screen.getByText('Physical assignment ≠ owner permission')).toBeVisible();
    expect(screen.getAllByText('LOCK').length).toBeGreaterThan(0);
    expect(screen.getAllByText('UNLOCK').length).toBeGreaterThan(0);
    expect(screen.getAllByText('READ_STATE').length).toBeGreaterThan(0);
    expect(screen.getAllByText('No owner commands').length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/mqtt credential|service-role|database password|device secret/i);
  });

  it('allocates stock, blocks no-stock candidates and preserves owner policy through unassignment', async () => {
    const user = userEvent.setup(); renderRoom(); await screen.findByRole('heading', { name: 'Master Suite' });
    await user.click(screen.getByRole('tab', { name: /Devices/ }));
    const spare = screen.getByText('1 available · NEW').closest('article')!;
    expect(spare).toHaveTextContent('LIMITED'); expect(spare).toHaveTextContent('LOCK'); expect(spare).toHaveTextContent('UNLOCK');
    await user.click(within(spare).getByRole('button', { name: 'Allocate' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Owner policy remains LIMITED with unchanged commands.');
    const allocated = screen.getByText('SL220-A001 · ONLINE').closest('article')!;
    expect(allocated).toHaveTextContent('LIMITED'); expect(allocated).toHaveTextContent('LOCK'); expect(allocated).toHaveTextContent('UNLOCK');
    const noStock = screen.getByText('No stock available').closest('article')!;
    expect(within(noStock).getByRole('button', { name: 'No stock' })).toBeDisabled();
    await user.click(within(allocated).getByRole('button', { name: 'Unassign' }));
    const dialog = screen.getByRole('dialog', { name: 'Unassign physical device?' });
    expect(dialog).toHaveTextContent('permissions are separate');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Owner policy remains LIMITED');
    expect(screen.getByText('1 available · NEW').closest('article')).toHaveTextContent('LOCK');
  });

  it('runs repository-driven automations and filters room activity', async () => {
    const user = userEvent.setup(); renderRoom(); await screen.findByRole('heading', { name: 'Master Suite' });
    await user.click(screen.getByRole('tab', { name: /Automations/ }));
    const comfort = screen.getAllByText('Comfort arrival')[0]!.closest('article')!;
    await user.click(within(comfort).getByRole('checkbox'));
    expect(await screen.findByRole('status')).toHaveTextContent('Automation state saved');
    await user.click(screen.getByRole('tab', { name: 'Activity Log' }));
    const table = screen.getByRole('table');
    expect(table).toHaveTextContent('Configuration reviewed');
    await user.type(screen.getByPlaceholderText('Search activity'), 'permission');
    expect(table).toHaveTextContent('Owner permission evaluated');
    expect(table).not.toHaveTextContent('Configuration reviewed');
  });

  it('traps and restores focus for navigation, directory and summary drawers', async () => {
    const user = userEvent.setup(); renderRoom(); await screen.findByRole('heading', { name: 'Master Suite' });
    const nav = screen.getByRole('button', { name: 'Open navigation' }); await user.click(nav); expect(within(screen.getByRole('dialog', { name: 'Primary navigation menu' })).getByRole('button', { name: 'Close navigation' })).toHaveFocus(); await user.keyboard('{Escape}'); expect(nav).toHaveFocus();
    const directory = screen.getByRole('button', { name: 'Open room directory' }); await user.click(directory); expect(within(screen.getByRole('dialog', { name: 'Room directory' })).getByRole('button', { name: 'Close room directory' })).toHaveFocus(); await user.keyboard('{Escape}'); expect(directory).toHaveFocus();
    const summary = screen.getByRole('button', { name: 'Open room summary' }); await user.click(summary); expect(within(screen.getByRole('dialog', { name: 'Room summary and save controls' })).getByRole('button', { name: 'Close room summary' })).toHaveFocus(); await user.keyboard('{Escape}'); expect(summary).toHaveFocus();
  });
});
