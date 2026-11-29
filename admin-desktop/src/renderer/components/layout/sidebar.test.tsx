import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

import { Sidebar } from './sidebar';

function LocationView() {
  const location = useLocation();
  return <output aria-label="Current route">{location.pathname}</output>;
}

describe('Sidebar', () => {
  it('keeps the flagship four destinations available and never disables inactive routes', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/admin/devices']}>
        <Sidebar activeItem="Devices" collapsed={false} onToggle={() => undefined} />
        <Routes><Route path="*" element={<LocationView />} /></Routes>
      </MemoryRouter>,
    );

    const navigation = screen.getByRole('navigation', { name: /primary navigation/i });
    const links = Array.from(navigation.querySelectorAll('a'));
    expect(links.map((link) => link.textContent?.trim())).toEqual(['Overview', 'Villas', 'Clients', 'Devices', 'Permissions']);
    expect(screen.queryByText('Settings')).not.toBeInTheDocument();
    expect(screen.queryByText('Inventory')).not.toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Clients' }));
    expect(screen.getByLabelText('Current route')).toHaveTextContent('/admin/users');
  });

  it('keeps a closed mobile drawer non-focusable and exposes labels when opened', async () => {
    const user = userEvent.setup();
    const originalMatchMedia = window.matchMedia?.bind(window);
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({
        matches: true,
        media: '(max-width: 900px)',
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
        dispatchEvent: () => true,
      }),
    });

    render(
      <MemoryRouter initialEntries={['/admin/devices']}>
        <Sidebar activeItem="Devices" collapsed={false} onToggle={() => undefined} />
      </MemoryRouter>,
    );

    const panel = screen.getByRole('complementary', { hidden: true });
    expect(panel).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('link', { name: 'Clients', hidden: true })).toHaveAttribute('tabindex', '-1');

    await user.click(screen.getByRole('button', { name: /open primary navigation/i }));
    const dialog = screen.getByRole('dialog', { name: /primary navigation menu/i });
    expect(dialog).not.toHaveAttribute('aria-hidden');
    expect(screen.getByRole('link', { name: 'Clients' })).not.toHaveAttribute('tabindex', '-1');
    expect(dialog.querySelector('.shared-navigation__close')).toHaveFocus();

    Object.defineProperty(window, 'matchMedia', { configurable: true, value: originalMatchMedia });
  });
});
