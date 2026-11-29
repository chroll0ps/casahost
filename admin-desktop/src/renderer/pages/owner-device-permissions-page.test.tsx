import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { createApplicationPlatform } from '../app/platform';
import { PlatformProvider } from '../app/platform-provider';
import { createRouteObjects } from '../app/routes';

function renderPage(path = '/admin/users/user-youssef-benkirane/device-permissions?houseId=house-villa-oceanic') {
  const platform = createApplicationPlatform({ useMockApi: true, enableMockRealtime: true, apiUrl: 'http://localhost:8080' });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter(createRouteObjects(), { initialEntries: [path] });
  return { platform, router, ...render(<QueryClientProvider client={client}><PlatformProvider platform={platform}><RouterProvider router={router} /></PlatformProvider></QueryClientProvider>) };
}

describe('owner device permission workspace', () => {
  it('renders title, rooms and devices, capabilities matrix and summary', async () => {
    renderPage();
    expect(await screen.findByText('Rooms & Devices', {}, { timeout: 4000 })).toBeVisible();
    expect(screen.getByRole('heading', { name: /Device Capabilities/ })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Permission Summary' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Security & Safety' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Recent Changes' })).toBeVisible();
  });

  it('allows toggling device capability permissions in the matrix table', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Rooms & Devices');
    const lightBtn = screen.getByRole('button', { name: /Grand Salon Ceiling Lights TURN_ON command rule/ });
    expect(lightBtn).toBeVisible();
    expect(screen.getByRole('button', { name: /Save policy/ })).toBeDisabled();
    await user.click(lightBtn);
    expect(screen.getByRole('button', { name: /Save policy/ })).toBeEnabled();
  });

  it('saves updated permissions cleanly', async () => {
    const user = userEvent.setup();
    const { router } = renderPage();
    await screen.findByText('Rooms & Devices');
    const lightBtn = screen.getByRole('button', { name: /Grand Salon Ceiling Lights TURN_ON command rule/ });
    await user.click(lightBtn);
    const saveBtn = screen.getByRole('button', { name: /Save policy/ });
    expect(saveBtn).toBeEnabled();
    await user.click(saveBtn);
    expect(await screen.findByRole('status')).toHaveTextContent('Owner permissions saved successfully');
    await waitFor(() => expect(saveBtn).toBeDisabled());
    expect(screen.queryByText(/Changes are not saved yet/)).not.toBeInTheDocument();

    // A second permission change must use the revision returned by the first
    // save; it must not require leaving and reopening the workspace.
    await user.click(screen.getByRole('button', { name: /Grand Salon Ceiling Lights TURN_OFF command rule/ }));
    expect(saveBtn).toBeEnabled();
    await user.click(saveBtn);
    await waitFor(() => expect(saveBtn).toBeDisabled());
    expect(screen.queryByRole('dialog', { name: 'Policy revision conflict' })).not.toBeInTheDocument();

    await router.navigate('/admin/dashboard');
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/dashboard'));
    expect(screen.queryByRole('dialog', { name: 'Leave owner permissions with unsaved changes?' })).not.toBeInTheDocument();
  });

  it('retries once when only the backend revision advanced without a policy change', async () => {
    const user = userEvent.setup();
    const { platform } = renderPage();
    await screen.findByText('Rooms & Devices');
    const current = await platform.services.ownerDeviceAccess.getWorkspace('user-youssef-benkirane', 'house-villa-oceanic');
    await platform.services.ownerDeviceAccess.savePolicy(current.user.id, current.property.houseId, {
      expectedRevision: current.revision,
      rules: current.rules,
      actorName: 'Background administrator refresh',
    });
    await user.click(screen.getByRole('button', { name: /Grand Salon Ceiling Lights TURN_ON command rule/ }));
    await user.click(screen.getByRole('button', { name: /Save policy/ }));
    expect(await screen.findByRole('status')).toHaveTextContent('Owner permissions saved successfully');
    expect(screen.queryByRole('dialog', { name: 'Policy revision conflict' })).not.toBeInTheDocument();
  });

  it('persists a second-property policy in the visible workspace and shows unknown-user state', async () => {
    const user = userEvent.setup();
    const first = renderPage('/admin/users/user-youssef-benkirane/device-permissions?houseId=house-villa-noor');
    const lights = await screen.findAllByText(/Noor Master Suite Lights/);
    expect(lights[0]).toBeVisible();
    const lightBtn = screen.getByRole('button', { name: /Noor Master Suite Lights TURN_ON command rule/ });
    await user.click(lightBtn);
    await user.click(screen.getByRole('button', { name: /Save policy/ }));
    expect(await screen.findByRole('status')).toHaveTextContent('saved successfully');
    first.unmount();
    renderPage('/admin/users/missing/device-permissions');
    expect(await screen.findByRole('heading', { name: 'Owner not found' })).toBeVisible();
  });

  it('authors an explicit room context selection, synchronizes URL context, and guards dirty navigation', async () => {
    const user = userEvent.setup();
    const { router } = renderPage();
    await screen.findByText('Rooms & Devices');
    await user.click(within(document.querySelector<HTMLElement>('.policy-directory')!).getByRole('button', { name: /Master Suite/ }));
    await waitFor(() => expect(router.state.location.search).toContain('roomId=room-oceanic-master-suite'));
    const lightBtn = screen.getByRole('button', { name: /Master Suite Climate SET_TEMPERATURE command rule/ });
    await user.click(lightBtn);
    await user.click(screen.getByRole('button', { name: 'Villa Oceanic' }));
    const guard = screen.getByRole('dialog', { name: 'Leave owner permissions with unsaved changes?' });
    await user.click(within(guard).getByRole('button', { name: 'Cancel' }));
    expect(router.state.location.pathname).toContain('device-permissions');
    await user.click(screen.getByRole('button', { name: 'Villa Oceanic' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Leave owner permissions with unsaved changes?' })).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/housings/house-villa-oceanic'));
  });

  it('keeps a stale revision conflict persistent for review and reapply', async () => {
    const user = userEvent.setup();
    const { platform } = renderPage();
    await screen.findByText('Rooms & Devices');
    const current = await platform.services.ownerDeviceAccess.getWorkspace('user-youssef-benkirane', 'house-villa-oceanic');
    const external = current.rules.map((rule, index) => index === 0 ? { ...rule, decision: 'ALLOW' as const } : rule);
    await platform.services.ownerDeviceAccess.savePolicy(current.user.id, current.property.houseId, { expectedRevision: current.revision, rules: external, actorName: 'Second Administrator' });
    const lightBtn = screen.getByRole('button', { name: /Grand Salon Ceiling Lights TURN_ON command rule/ });
    await user.click(lightBtn);
    const saveButton = screen.getByRole('button', { name: /Save policy/ });
    await user.click(saveButton);
    let conflict = await screen.findByRole('dialog', { name: 'Policy revision conflict' });
    expect(conflict).toHaveTextContent('Revision 8');
    expect(within(conflict).getByRole('button', { name: 'Keep editing' })).toHaveFocus();
    await user.keyboard('{Shift>}{Tab}{/Shift}');
    expect(within(conflict).getByRole('button', { name: 'Reapply draft to latest' })).toHaveFocus();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Policy revision conflict' })).not.toBeInTheDocument());
    expect(saveButton).toHaveFocus();
    await user.click(saveButton);
    conflict = await screen.findByRole('dialog', { name: 'Policy revision conflict' });
    await user.click(within(conflict).getByRole('button', { name: 'Review latest' }));
    expect(within(conflict).getByRole('region', { name: 'Local draft and latest policy comparison' })).toHaveTextContent(/→/);
    await user.click(within(conflict).getByRole('button', { name: 'Reapply draft to latest' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Policy revision conflict' })).not.toBeInTheDocument());
    expect(screen.getByRole('status')).toHaveTextContent('saved successfully');
  });
});
