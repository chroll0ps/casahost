import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';

import { evaluatePlanSelection } from '../domain/plan-eligibility';
import { usePlanEligibilityQuery } from '../hooks/use-platform-queries';
import { RepositoryError } from '../repositories/interfaces';
import { createMockDatabase } from '../repositories/mock/mock-database';
import { createDemoOnboardingDraft, createEmptyOnboardingDraft, useOnboardingDraftStore } from '../stores/onboarding-draft-store';
import { PlanTierPage } from './plan-tier-page';

vi.mock('../hooks/use-platform-queries', () => ({ usePlanEligibilityQuery: vi.fn() }));
const mockedQuery = vi.mocked(usePlanEligibilityQuery);
const database = createMockDatabase();

function successResult(draft = useOnboardingDraftStore.getState().draft) {
  return {
    isPending: false, isError: false, error: null, refetch: vi.fn(),
    data: evaluatePlanSelection(database.plans, database.modules, draft, draft.planSelection?.selectedPlanId, draft.planSelection?.selectedModuleIds ?? []),
  } as unknown as ReturnType<typeof usePlanEligibilityQuery>;
}

function renderPage() {
  const router = createMemoryRouter([
    { path: '/admin/housings/:houseId/onboarding/plan', element: <PlanTierPage /> },
    { path: '/admin/housings/new', element: <h1>Property Details destination</h1> },
    { path: '/admin/housings/:houseId/onboarding/controllers', element: <h1>Controllers destination</h1> },
  ], { initialEntries: ['/admin/housings/draft-property-setup/onboarding/plan'] });
  return { ...render(<RouterProvider router={router} />), router };
}

describe('onboarding management plan and tier', () => {
  beforeEach(() => {
    useOnboardingDraftStore.setState({ draft: createDemoOnboardingDraft() });
    mockedQuery.mockImplementation((_id, draft) => successResult(draft));
  });

  it('renders loading and repository error/retry states', async () => {
    const user = userEvent.setup();
    mockedQuery.mockReturnValue({ isPending: true } as ReturnType<typeof usePlanEligibilityQuery>);
    const first = renderPage();
    expect(screen.getByRole('heading', { name: 'Preparing plans and eligibility' })).toBeVisible();
    first.unmount();
    const refetch = vi.fn();
    mockedQuery.mockReturnValue({ isPending: false, isError: true, error: new Error('Plan service offline.'), refetch } as unknown as ReturnType<typeof usePlanEligibilityQuery>);
    renderPage();
    expect(screen.getByRole('alert')).toHaveTextContent('Plan service offline.');
    await user.click(screen.getByRole('button', { name: 'Retry plans' }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it('shows an actionable invalid draft state', () => {
    useOnboardingDraftStore.setState({ draft: createEmptyOnboardingDraft() });
    renderPage();
    expect(screen.getByRole('heading', { name: 'Onboarding draft is unavailable' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Return to Property Details' })).toBeVisible();
  });

  it('maps an unknown onboarding identifier to actionable recovery', () => {
    mockedQuery.mockReturnValue({ isPending: false, isError: true, error: new RepositoryError('NOT_FOUND', 'The onboarding draft or property was not found.'), refetch: vi.fn() } as unknown as ReturnType<typeof usePlanEligibilityQuery>);
    renderPage();
    expect(screen.getByRole('heading', { name: 'Onboarding draft is unavailable' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Return to Property Details' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Retry plans' })).not.toBeInTheDocument();
  });

  it('renders all four plans and seven repository modules with restriction reasons', () => {
    renderPage();
    for (const plan of database.plans) expect(screen.getByRole('heading', { name: plan.name })).toBeVisible();
    for (const module of database.modules) expect(screen.getAllByText(module.name).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Requires Platinum plan or higher/).length).toBeGreaterThan(0);
    expect(screen.getByRole('radio', { name: /Gold plan, selected/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getAllByText('Eligibility details')).toHaveLength(7);
  });

  it('exposes module device relationships and prerequisites in keyboard-accessible disclosures', async () => {
    const user = userEvent.setup(); renderPage();
    const disclosures = screen.getAllByText('Eligibility details');
    await user.click(disclosures[0]!);
    const details = document.getElementById('module-details-module-energy');
    expect(details).toHaveAttribute('open');
    expect(within(details!).getByText('Required devices')).toBeVisible();
    expect(within(details!).getByText('Approved energy meter or circuit monitor')).toBeVisible();
    expect(within(details!).getAllByText('Sensors').length).toBeGreaterThan(0);
  });

  it('reconciles modules on plan switching and distinguishes included modules', async () => {
    const user = userEvent.setup(); renderPage();
    await user.click(screen.getByRole('radio', { name: 'Silver plan' }));
    expect(screen.queryByRole('heading', { name: 'Preparing plans and eligibility' })).not.toBeInTheDocument();
    expect(useOnboardingDraftStore.getState().draft.planSelection?.selectedTier).toBe('SILVER');
    expect(useOnboardingDraftStore.getState().draft.planSelection?.selectedModuleIds).toEqual(['module-energy', 'module-water']);
    expect(screen.getByRole('status')).toHaveTextContent('Silver selected. 3 unavailable modules removed for Silver.');
    expect(screen.getByText('Not applied')).toBeVisible();
    const platinum = screen.getByRole('radio', { name: 'Platinum plan' });
    await user.click(platinum);
    expect(useOnboardingDraftStore.getState().draft.planSelection?.selectedTier).toBe('PLATINUM');
    expect(screen.getAllByText('Included').length).toBeGreaterThan(0);
  });

  it('blocks continue on exceeded plans and persists a valid unlimited selection', async () => {
    const user = userEvent.setup(); renderPage();
    expect(screen.getAllByRole('button', { name: /Continue/ })[0]).toBeDisabled();
    const signatureButton = screen.getByRole('radio', { name: 'Signature plan' });
    await user.click(signatureButton);
    expect(screen.getAllByText('Contact Sales').length).toBeGreaterThan(0);
    const continueButton = screen.getAllByRole('button', { name: /Continue/ })[0]!;
    expect(continueButton).toBeEnabled();
    await user.click(continueButton);
    expect(await screen.findByRole('heading', { name: 'Controllers destination' })).toBeVisible();
    expect(useOnboardingDraftStore.getState().draft.planSelection?.selectedTier).toBe('SIGNATURE');
  });

  it('preserves Phase 9 and 10 draft values when navigating back and across remount', async () => {
    const user = userEvent.setup(); const first = renderPage();
    await user.click(screen.getByRole('radio', { name: 'Signature plan' }));
    const savedName = useOnboardingDraftStore.getState().draft.property.propertyName;
    await user.click(screen.getAllByRole('button', { name: 'Back' })[0]!);
    expect(await screen.findByRole('heading', { name: 'Property Details destination' })).toBeVisible();
    expect(useOnboardingDraftStore.getState().draft.property.propertyName).toBe(savedName);
    first.unmount();
    renderPage();
    expect(useOnboardingDraftStore.getState().draft.planSelection?.selectedTier).toBe('SIGNATURE');
  });

  it('restores focus after closing mobile navigation with Escape', async () => {
    const user = userEvent.setup(); renderPage();
    const opener = screen.getByRole('button', { name: 'Open navigation' });
    await user.click(opener); expect(screen.getByRole('button', { name: 'Close navigation' })).toHaveFocus();
    await user.keyboard('{Escape}'); expect(opener).toHaveFocus();
  });
});
