import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';

import type { CasahostDesktopApi } from '../../shared/desktop-api';
import { createApplicationPlatform } from '../app/platform';
import { PlatformProvider } from '../app/platform-provider';
import { LoginPage } from './login-page';

const environment = {
  useMockApi: true,
  enableMockRealtime: true,
  apiUrl: 'http://localhost:8080',
} as const;

function createDesktopApi(): CasahostDesktopApi {
  return {
    app: { getVersion: vi.fn().mockResolvedValue('0.1.0') },
    auth: {
      saveSecureCredential: vi.fn().mockResolvedValue(undefined),
      getSecureCredential: vi.fn().mockResolvedValue(null),
      clearSecureCredential: vi.fn().mockResolvedValue(undefined),
    },
    files: { saveReport: vi.fn().mockResolvedValue({ status: 'cancelled' }) },
    notifications: { show: vi.fn().mockResolvedValue(undefined) },
  };
}

function renderLogin(desktopApi = createDesktopApi()) {
  Object.defineProperty(window, 'casahostDesktop', {
    configurable: true,
    value: desktopApi,
  });
  const platform = createApplicationPlatform(environment);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const router = createMemoryRouter([
    { path: '/admin/login', element: <LoginPage /> },
    { path: '/admin/dashboard', element: <h1>Operations dashboard</h1> },
  ], { initialEntries: ['/admin/login'] });

  render(
    <QueryClientProvider client={queryClient}>
      <PlatformProvider platform={platform}>
        <RouterProvider router={router} />
      </PlatformProvider>
    </QueryClientProvider>,
  );

  return { desktopApi, router };
}

describe('admin login', () => {
  it('validates empty credentials inline', async () => {
    const user = userEvent.setup();
    renderLogin();

    await user.click(screen.getByRole('button', { name: 'Sign In' }));

    expect(await screen.findByText('Enter your email or username.')).toBeVisible();
    expect(screen.getByText('Enter your password.')).toBeVisible();
  });

  it('translates invalid credentials into a safe form error', async () => {
    const user = userEvent.setup();
    renderLogin();

    await user.type(screen.getByLabelText('Email or Username'), 'admin@casahost.local');
    await user.type(screen.getByLabelText('Password'), 'incorrect');
    await user.click(screen.getByRole('button', { name: 'Sign In' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The email, username, or password is incorrect.',
    );
  });

  it('navigates after successful credential login', async () => {
    const user = userEvent.setup();
    renderLogin();

    await user.type(screen.getByLabelText('Email or Username'), 'admin@casahost.local');
    await user.type(screen.getByLabelText('Password'), 'password');
    await user.click(screen.getByRole('button', { name: 'Sign In' }));

    expect(await screen.findByRole('heading', { name: 'Operations dashboard' })).toBeVisible();
  });

  it('toggles password visibility accessibly', async () => {
    const user = userEvent.setup();
    renderLogin();
    const password = screen.getByLabelText('Password');

    expect(password).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect(password).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Hide password' })).toBeVisible();
  });

  it('opens demo mode through the same authentication service', async () => {
    const user = userEvent.setup();
    renderLogin();

    await user.click(screen.getByRole('button', { name: 'Continue in Demo Mode' }));

    expect(await screen.findByRole('heading', { name: 'Operations dashboard' })).toBeVisible();
  });

  it('persists only the opaque refresh credential when remember me is selected', async () => {
    const user = userEvent.setup();
    const desktopApi = createDesktopApi();
    renderLogin(desktopApi);

    await user.type(screen.getByLabelText('Email or Username'), 'admin@casahost.local');
    await user.type(screen.getByLabelText('Password'), 'password');
    await user.click(screen.getByRole('checkbox', { name: 'Remember me' }));
    await user.click(screen.getByRole('button', { name: 'Sign In' }));

    await waitFor(() => {
      expect(desktopApi.auth.saveSecureCredential).toHaveBeenCalledWith(
        'mock-opaque-refresh-credential',
      );
    });
    expect(desktopApi.auth.saveSecureCredential).not.toHaveBeenCalledWith('mock-access-token');
  });
});
