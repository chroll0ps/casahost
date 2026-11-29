import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';

import { usePropertyOnboardingConfigurationQuery } from '../hooks/use-platform-queries';
import { ONBOARDING_ROOM_DEFINITIONS, ONBOARDING_ROOM_MAX_QUANTITY } from '../domain/onboarding-calculations';
import { createDemoOnboardingDraft, useOnboardingDraftStore } from '../stores/onboarding-draft-store';
import { PropertyOnboardingPage } from './property-onboarding-page';

vi.mock('../hooks/use-platform-queries', () => ({ usePropertyOnboardingConfigurationQuery: vi.fn() }));
const mockedQuery = vi.mocked(usePropertyOnboardingConfigurationQuery);
const configuration = { owners: [{ id: 'user-karim-bennani', displayName: 'Karim Bennani' }], cities: ['Tangier', 'Casablanca'] };
let revokeObjectUrl: ReturnType<typeof vi.fn>;

function queryResult(overrides: Record<string, unknown> = {}) {
  return { isPending: false, isError: false, data: configuration, error: null, refetch: vi.fn(), ...overrides } as unknown as ReturnType<typeof usePropertyOnboardingConfigurationQuery>;
}

function renderOnboarding(strict = false) {
  const router = createMemoryRouter([
    { path: '/admin/housings/new', element: <PropertyOnboardingPage /> },
    { path: '/admin/housings/:houseId/onboarding/plan', element: <h1>Plan placeholder</h1> },
    { path: '/admin/housings', element: <h1>Portfolio destination</h1> },
  ], { initialEntries: ['/admin/housings/new'] });
  const element = <RouterProvider router={router} />;
  return { ...render(strict ? <StrictMode>{element}</StrictMode> : element), router };
}

describe('property onboarding profile and rooms', () => {
  beforeEach(() => {
    mockedQuery.mockReturnValue(queryResult());
    useOnboardingDraftStore.setState({ draft: createDemoOnboardingDraft() });
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:preview') });
    revokeObjectUrl = vi.fn();
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectUrl });
  });

  it('renders loading and repository error/retry states', async () => {
    const user = userEvent.setup();
    mockedQuery.mockReturnValue(queryResult({ isPending: true, data: undefined }));
    const loading = renderOnboarding();
    expect(screen.getByRole('heading', { name: 'Preparing property onboarding' })).toBeVisible();
    loading.unmount();
    const refetch = vi.fn();
    mockedQuery.mockReturnValue(queryResult({ isError: true, data: undefined, error: new Error('Owner service offline.'), refetch }));
    renderOnboarding();
    expect(screen.getByRole('alert')).toHaveTextContent('Owner service offline.');
    await user.click(screen.getByRole('button', { name: 'Retry configuration' }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it('renders every room type and updates live totals with accessible controls and limits', async () => {
    const user = userEvent.setup();
    renderOnboarding();
    for (const definition of ONBOARDING_ROOM_DEFINITIONS) expect(screen.getByText(definition.label)).toBeVisible();
    const staffAdd = screen.getByRole('button', { name: 'Increase Staff Room quantity' });
    await user.click(staffAdd);
    expect(screen.getByLabelText('Staff Room quantity')).toHaveTextContent('1');
    expect(screen.getAllByText('18').length).toBeGreaterThan(0);
    act(() => useOnboardingDraftStore.getState().setRoomQuantity('STAFF_ROOM', ONBOARDING_ROOM_MAX_QUANTITY));
    expect(screen.getByRole('button', { name: 'Increase Staff Room quantity' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Decrease Staff Room quantity' }));
    expect(screen.getByLabelText('Staff Room quantity')).toHaveTextContent(String(ONBOARDING_ROOM_MAX_QUANTITY - 1));
  });

  it('normalizes codes, validates the complete required matrix and focuses the first invalid field', async () => {
    const user = userEvent.setup();
    renderOnboarding();
    const name = screen.getByLabelText(/Property Name/);
    const code = screen.getByLabelText(/Property Code/);
    await user.clear(code); await user.type(code, 'abc 12');
    expect(code).toHaveValue('ABC12');
    await user.clear(name);
    await user.clear(code);
    await user.selectOptions(screen.getByLabelText(/Owner/), '');
    await user.selectOptions(screen.getByLabelText(/City/), '');
    await user.clear(screen.getByLabelText(/Address/));
    await user.clear(screen.getByLabelText(/Contract Start Date/));
    await user.click(screen.getAllByRole('button', { name: /Save & Continue/ })[0]!);
    expect(await screen.findByText('Enter a meaningful property name.')).toBeVisible();
    expect(screen.getByText('Property code is required.')).toBeVisible();
    expect(screen.getByText('Select a property owner.')).toBeVisible();
    expect(screen.getByText('Select a supported city.')).toBeVisible();
    expect(screen.getByText('Enter a complete property address.')).toBeVisible();
    expect(screen.getByText('Choose a valid contract start date.')).toBeVisible();
    expect(name).toHaveFocus();
  });

  it('rejects malformed normalized property codes and focuses code after prior fields are valid', async () => {
    const user = userEvent.setup();
    renderOnboarding();
    const code = screen.getByLabelText(/Property Code/);
    await user.clear(code);
    await user.type(code, 'a-');
    expect(code).toHaveValue('A-');
    await user.click(screen.getAllByRole('button', { name: /Save & Continue/ })[0]!);
    expect(await screen.findByText('Use uppercase letters, numbers and hyphens only.')).toBeVisible();
    expect(code).toHaveFocus();
  });

  it('rejects invalid image type and size', () => {
    const view = renderOnboarding();
    const inputs = view.container.querySelectorAll<HTMLInputElement>('input[type="file"]');
    const input = inputs[0]!;
    fireEvent.change(input, { target: { files: [new File(['bad'], 'villa.pdf', { type: 'application/pdf' })] } });
    expect(screen.getByText(/approved PNG, JPEG or WEBP/)).toBeVisible();
    fireEvent.change(input, { target: { files: [new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'huge.png', { type: 'image/png' })] } });
    expect(screen.getByText(/no larger than 10 MB/)).toBeVisible();
    view.unmount();
  });

  it('creates one URL per upload and revokes replacements, removal and unmount under Strict Mode', () => {
    const createObjectUrl = vi.fn().mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:second').mockReturnValueOnce('blob:third');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectUrl });
    const view = renderOnboarding(true);
    const input = () => view.container.querySelector<HTMLInputElement>('.onboarding-image-actions input[type="file"]')!;
    fireEvent.change(input(), { target: { files: [new File(['one'], 'one.png', { type: 'image/png' })] } });
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(screen.getByAltText('Selected property preview')).toHaveAttribute('src', 'blob:first');
    expect(revokeObjectUrl).not.toHaveBeenCalled();
    fireEvent.change(input(), { target: { files: [new File(['two'], 'two.webp', { type: 'image/webp' })] } });
    expect(createObjectUrl).toHaveBeenCalledTimes(2);
    expect(revokeObjectUrl).toHaveBeenNthCalledWith(1, 'blob:first');
    fireEvent.click(screen.getByRole('button', { name: 'Remove property image' }));
    expect(revokeObjectUrl).toHaveBeenNthCalledWith(2, 'blob:second');
    fireEvent.change(input(), { target: { files: [new File(['three'], 'three.jpg', { type: 'image/jpeg' })] } });
    expect(createObjectUrl).toHaveBeenCalledTimes(3);
    view.unmount();
    expect(revokeObjectUrl).toHaveBeenCalledTimes(3);
    expect(revokeObjectUrl).toHaveBeenNthCalledWith(3, 'blob:third');
  });

  it('persists the typed draft across remount and continues to the Phase 10 placeholder', async () => {
    const user = userEvent.setup();
    const first = renderOnboarding();
    const name = screen.getByLabelText(/Property Name/);
    await user.clear(name); await user.type(name, 'Villa Continuity');
    first.unmount();
    renderOnboarding();
    expect(screen.getByLabelText(/Property Name/)).toHaveValue('Villa Continuity');
    await user.click(screen.getAllByRole('button', { name: /Save & Continue/ })[0]!);
    expect(await screen.findByRole('heading', { name: 'Plan placeholder' })).toBeVisible();
    expect(useOnboardingDraftStore.getState().draft.updatedAt).not.toBeNull();
  });

  it('supports Save & Exit, clear confirmation, and mobile navigation focus restoration', async () => {
    const user = userEvent.setup();
    const first = renderOnboarding();
    await user.click(screen.getAllByRole('button', { name: 'Save & Exit' })[0]!);
    expect(await screen.findByRole('heading', { name: 'Portfolio destination' })).toBeVisible();
    first.unmount();
    renderOnboarding();
    await user.click(screen.getByRole('button', { name: /Clear Draft/ }));
    const confirm = screen.getByRole('dialog', { name: 'Clear onboarding draft?' });
    await user.click(within(confirm).getByRole('button', { name: 'Confirm' }));
    expect(screen.getByLabelText(/Property Name/)).toHaveValue('');
    const opener = screen.getByRole('button', { name: 'Open navigation' });
    await user.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Primary navigation menu' });
    expect(within(dialog).getByRole('button', { name: 'Close navigation' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(opener).toHaveFocus();
  });
});
