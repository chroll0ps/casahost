import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { createApplicationPlatform } from '../app/platform';
import { PlatformProvider } from '../app/platform-provider';
import { createDemoOnboardingDraft, useOnboardingDraftStore } from '../stores/onboarding-draft-store';
import { PropertyActivationPage } from './property-activation-page';

function renderActivation() {
  const platform = createApplicationPlatform({
    useMockApi: true,
    enableMockRealtime: true,
    apiUrl: 'http://localhost:8080',
  });
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  const router = createMemoryRouter(
    [
      { path: '/admin/housings/:houseId/onboarding/activation', element: <PropertyActivationPage /> },
      { path: '/admin/housings', element: <h1>Portfolio Destination</h1> },
    ],
    { initialEntries: ['/admin/housings/draft-property-setup/onboarding/activation'] }
  );

  return {
    platform,
    ...render(
      <QueryClientProvider client={client}>
        <PlatformProvider platform={platform}>
          <RouterProvider router={router} />
        </PlatformProvider>
      </QueryClientProvider>
    ),
  };
}

describe('PropertyActivationPage', () => {
  beforeEach(() => {
    useOnboardingDraftStore.setState({ draft: createDemoOnboardingDraft() });
  });

  it('renders activation summary with 3-step indicator', () => {
    renderActivation();

    expect(screen.getByRole('heading', { name: 'Property Activation' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Property Overview' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Activation Summary' })).toBeVisible();
    expect(screen.getByRole('button', { name: /Activate Property Now/ })).toBeVisible();
  });

  it('triggers property activation mutation and navigates to portfolio on success', async () => {
    const user = userEvent.setup();
    renderActivation();

    const activateButton = screen.getByRole('button', { name: /Activate Property Now/ });
    await user.click(activateButton);

    expect(await screen.findByRole('heading', { name: 'Portfolio Destination' })).toBeVisible();
  });

  it('renders incomplete draft warning if property details are missing', () => {
    useOnboardingDraftStore.setState({
      draft: {
        ...createDemoOnboardingDraft(),
        property: {
          propertyName: '',
          propertyCode: '',
          ownerId: '',
          city: '',
          address: '',
          contractStartDate: '',
        },
      },
    });

    renderActivation();
    expect(screen.getByRole('heading', { name: 'Onboarding draft incomplete' })).toBeVisible();
  });
});
