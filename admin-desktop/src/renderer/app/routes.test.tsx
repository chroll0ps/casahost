import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';

import { createApplicationPlatform } from './platform';
import { PlatformProvider } from './platform-provider';
import { appRouteDefinitions, createRouteObjects } from './routes';

describe('admin route foundation', () => {
  it('defines every Phase 0 route skeleton', () => {
    expect(appRouteDefinitions.map(({ path }) => path)).toEqual([
      '/admin/login',
      '/admin/dashboard',
      '/admin/housings',
      '/admin/housings/new',
      '/admin/housings/:houseId',
      '/admin/housings/:houseId/onboarding/property',
      '/admin/housings/:houseId/onboarding/plan',
      '/admin/housings/:houseId/onboarding/rooms',
      '/admin/housings/:houseId/onboarding/controllers',
      '/admin/housings/:houseId/onboarding/devices',
      '/admin/housings/:houseId/onboarding/bindings',
      '/admin/housings/:houseId/onboarding/activation',
      '/admin/housings/:houseId/rooms',
      '/admin/rooms',
      '/admin/rooms/:roomId',
      '/admin/devices',
      '/admin/users',
      '/admin/users/:userId',
      '/admin/users/:userId/device-permissions',
      '/admin/diagnostics/permission-simulator',
    ]);
  });

  it('renders activation route cleanly when navigated to', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const platform = createApplicationPlatform({ useMockApi: true, enableMockRealtime: true, apiUrl: 'http://localhost:8080' });
    const router = createMemoryRouter(createRouteObjects(), {
      initialEntries: ['/admin/housings/villa-oceanic/onboarding/activation'],
    });

    render(
      <QueryClientProvider client={queryClient}>
        <PlatformProvider platform={platform}>
          <RouterProvider router={router} />
        </PlatformProvider>
      </QueryClientProvider>
    );

    expect(await screen.findByRole('heading', { name: /activation readiness/i })).toBeVisible();
  });

  it('renders the Phase 2 internal preview without changing the route contract', async () => {
    const router = createMemoryRouter(createRouteObjects(), {
      initialEntries: ['/admin/design-system'],
    });

    render(<RouterProvider router={router} />);

    expect(await screen.findByRole('heading', { name: 'CASAHOST interface system' })).toBeVisible();
    expect(screen.getByRole('navigation', { name: 'Primary navigation' })).toBeVisible();
    expect(appRouteDefinitions).toHaveLength(20);
  });
});
