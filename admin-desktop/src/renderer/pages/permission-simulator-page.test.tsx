import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { createRouteObjects } from '../app/routes';
import { PermissionSimulatorPage } from './permission-simulator-page';

function renderSimulator(path = '/admin/diagnostics/permission-simulator') {
  const router = createMemoryRouter(createRouteObjects(), {
    initialEntries: [path],
  });
  return {
    router,
    ...render(<RouterProvider router={router} />),
  };
}

describe('Permission Simulator & Diagnostic Interface (Phase 16)', () => {
  it('renders header, diagnostic badge, parameters and initial ALLOW decision for Youssef Benkirane on Smart Lock UNLOCK', async () => {
    renderSimulator();

    expect(await screen.findByRole('heading', { name: /Permission Simulator & Diagnostics/i })).toBeVisible();
    expect(screen.getByText('Admin Diagnostic Access')).toBeVisible();
    expect(screen.getByLabelText(/Subject User/i)).toHaveValue('user-youssef-benkirane');
    expect(screen.getByLabelText(/Target Property/i)).toHaveValue('house-villa-oceanic');
    expect(screen.getByLabelText(/Target Device/i)).toHaveValue('device-lock-entrance-001');
    expect(screen.getByLabelText(/Requested Command \/ Action/i)).toHaveValue('UNLOCK');

    // Hero result check
    const hero = screen.getByRole('region', { name: 'Evaluation outcome' });
    expect(hero).toHaveTextContent('ALLOW');
    expect(hero).toHaveTextContent('VALID_AUTHORIZATION');
    expect(hero).toHaveTextContent('ROLE_BASELINE');
    expect(hero).toHaveTextContent(/Authorized to execute UNLOCK/i);

    // Trace pipeline
    expect(screen.getByRole('heading', { name: /Authorization Evaluation Pipeline Trace/i })).toBeVisible();
    expect(screen.getByText(/Tenant Isolation/i)).toBeVisible();
    expect(screen.getAllByText(/Property Membership/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Device Model Capabilities/i)).toBeVisible();
    expect(screen.getByText(/System Safety Boundary/i)).toBeVisible();

    // Owner Experience Preview
    expect(screen.getByRole('heading', { name: /Owner Experience Preview/i })).toBeVisible();
    expect(screen.getByText('YES (Visible)')).toBeVisible();
    expect(screen.getByText('YES (Interactive)')).toBeVisible();
  });

  it('updates evaluation to DENY with CROSS_TENANT when Cross-Tenant override is toggled', async () => {
    const user = userEvent.setup();
    renderSimulator();

    await screen.findByRole('heading', { name: /Permission Simulator & Diagnostics/i });
    const crossTenantCheckbox = screen.getByLabelText(/Force Cross-Tenant Mismatch/i);
    await user.click(crossTenantCheckbox);

    const hero = screen.getByRole('region', { name: 'Evaluation outcome' });
    expect(hero).toHaveTextContent('DENY');
    expect(hero).toHaveTextContent('CROSS_TENANT');
    expect(hero).toHaveTextContent(/User belongs to a different tenant organization/i);
  });

  it('updates evaluation to DENY with NO_PROPERTY_MEMBERSHIP when membership override is toggled', async () => {
    const user = userEvent.setup();
    renderSimulator();

    await screen.findByRole('heading', { name: /Permission Simulator & Diagnostics/i });
    const noMembershipCheckbox = screen.getByLabelText(/Simulate Missing Property Membership/i);
    await user.click(noMembershipCheckbox);

    const hero = screen.getByRole('region', { name: 'Evaluation outcome' });
    expect(hero).toHaveTextContent('DENY');
    expect(hero).toHaveTextContent('NO_PROPERTY_MEMBERSHIP');
  });

  it('updates evaluation to DENY with ROOM_OUT_OF_SCOPE when room override is toggled', async () => {
    const user = userEvent.setup();
    renderSimulator();

    await screen.findByRole('heading', { name: /Permission Simulator & Diagnostics/i });
    const outOfScopeCheckbox = screen.getByLabelText(/Simulate Out-of-Scope Room Access/i);
    await user.click(outOfScopeCheckbox);

    const hero = screen.getByRole('region', { name: 'Evaluation outcome' });
    expect(hero).toHaveTextContent('DENY');
    expect(hero).toHaveTextContent('ROOM_OUT_OF_SCOPE');
  });

  it('updates evaluation to DENY with DEVICE_NOT_INSTALLED when uninstalled hardware is simulated', async () => {
    const user = userEvent.setup();
    renderSimulator();

    await screen.findByRole('heading', { name: /Permission Simulator & Diagnostics/i });
    const uninstalledCheckbox = screen.getByLabelText(/Simulate Uninstalled \/ Decommissioned Hardware/i);
    await user.click(uninstalledCheckbox);

    const hero = screen.getByRole('region', { name: 'Evaluation outcome' });
    expect(hero).toHaveTextContent('DENY');
    expect(hero).toHaveTextContent('DEVICE_NOT_INSTALLED');
  });

  it('updates evaluation to DENY with DEVICE_HIDDEN when hidden hardware is simulated', async () => {
    const user = userEvent.setup();
    renderSimulator();

    await screen.findByRole('heading', { name: /Permission Simulator & Diagnostics/i });
    const hiddenCheckbox = screen.getByLabelText(/Simulate Hidden Hardware State/i);
    await user.click(hiddenCheckbox);

    const hero = screen.getByRole('region', { name: 'Evaluation outcome' });
    expect(hero).toHaveTextContent('DENY');
    expect(hero).toHaveTextContent('DEVICE_HIDDEN');
  });

  it('evaluates UNSUPPORTED_CAPABILITY under DEVICE_CAPABILITY when selecting an incompatible command', async () => {
    const user = userEvent.setup();
    renderSimulator();

    await screen.findByRole('heading', { name: /Permission Simulator & Diagnostics/i });
    // Switch target device to Master Suite Climate (CH-AC300)
    const deviceSelect = screen.getByLabelText(/Target Device/i);
    await user.selectOptions(deviceSelect, 'device-ac-ms-001');

    // Switch command to UNLOCK (which AC does not support)
    const commandSelect = screen.getByLabelText(/Requested Command \/ Action/i);
    await user.selectOptions(commandSelect, 'UNLOCK');

    const hero = screen.getByRole('region', { name: 'Evaluation outcome' });
    expect(hero).toHaveTextContent('DENY');
    expect(hero).toHaveTextContent('UNSUPPORTED_CAPABILITY');
    expect(hero).toHaveTextContent('DEVICE_CAPABILITY');
    expect(hero).toHaveTextContent(/Installed device model does not support UNLOCK/i);
  });

  it('evaluates ADMINISTRATIVE_RESTRICTION under SYSTEM_SAFETY for ordinary owners on firmware update', async () => {
    const user = userEvent.setup();
    renderSimulator();

    await screen.findByRole('heading', { name: /Permission Simulator & Diagnostics/i });
    // Switch to Edge Gateway
    const deviceSelect = screen.getByLabelText(/Target Device/i);
    await user.selectOptions(deviceSelect, 'device-gateway-oceanic-001');

    // Switch command to UPDATE_FIRMWARE
    const commandSelect = screen.getByLabelText(/Requested Command \/ Action/i);
    await user.selectOptions(commandSelect, 'UPDATE_FIRMWARE');

    const hero = screen.getByRole('region', { name: 'Evaluation outcome' });
    expect(hero).toHaveTextContent('DENY');
    expect(hero).toHaveTextContent('ADMINISTRATIVE_RESTRICTION');
    expect(hero).toHaveTextContent('SYSTEM_SAFETY');
  });

  it('evaluates explicit policy rule override to DENY with EXPLICIT_DENY', async () => {
    const user = userEvent.setup();
    renderSimulator();

    await screen.findByRole('heading', { name: /Permission Simulator & Diagnostics/i });
    const ruleSelect = screen.getByLabelText(/Explicit Policy Rule Override/i);
    await user.selectOptions(ruleSelect, 'DENY');

    const hero = screen.getByRole('region', { name: 'Evaluation outcome' });
    expect(hero).toHaveTextContent('DENY');
    expect(hero).toHaveTextContent('EXPLICIT_DENY');
    expect(hero).toHaveTextContent('CAPABILITY_POLICY');
  });

  it('resets all simulation overrides when clicking Reset Overrides button', async () => {
    const user = userEvent.setup();
    renderSimulator();

    await screen.findByRole('heading', { name: /Permission Simulator & Diagnostics/i });
    const crossTenantCheckbox = screen.getByLabelText(/Force Cross-Tenant Mismatch/i);
    await user.click(crossTenantCheckbox);
    expect(crossTenantCheckbox).toBeChecked();

    const resetBtn = screen.getByRole('button', { name: /Reset Overrides/i });
    await user.click(resetBtn);

    expect(crossTenantCheckbox).not.toBeChecked();
    const hero = screen.getByRole('region', { name: 'Evaluation outcome' });
    expect(hero).toHaveTextContent('ALLOW');
  });

  it('restricts non-admin roles without diagnostic authorization', async () => {
    const router = createMemoryRouter(
      [
        {
          path: '/admin/diagnostics/permission-simulator',
          element: <PermissionSimulatorPage adminRole="VIP_OWNER" />,
        },
      ],
      { initialEntries: ['/admin/diagnostics/permission-simulator'] }
    );

    render(<RouterProvider router={router} />);

    expect(await screen.findByText(/Diagnostic Access Restricted/i)).toBeVisible();
    expect(screen.getByText(/Current role:/i)).toHaveTextContent('VIP_OWNER');
    expect(screen.getByRole('button', { name: /Return to User Directory/i })).toBeVisible();
  });

  it('confirms simulation overrides operate in-memory only without mutating external state', async () => {
    const user = userEvent.setup();
    renderSimulator();

    await screen.findByRole('heading', { name: /Permission Simulator & Diagnostics/i });

    // Enable non-persistent chaos override
    const crossTenantCheckbox = screen.getByLabelText(/Force Cross-Tenant Mismatch/i);
    await user.click(crossTenantCheckbox);
    expect(screen.getByRole('region', { name: 'Evaluation outcome' })).toHaveTextContent('DENY');

    // Uncheck and verify isolated in-memory re-computation restores immediately
    await user.click(crossTenantCheckbox);
    expect(screen.getByRole('region', { name: 'Evaluation outcome' })).toHaveTextContent('ALLOW');
    expect(screen.getByText(/Diagnostic simulation runs entirely in-memory/i)).toBeVisible();
  });
});
