import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

import { GlobalCommandPalette } from './global-command-palette';

function LocationView() {
  const location = useLocation();
  return <output aria-label="Current route">{location.pathname}</output>;
}

function renderPalette() {
  return render(
    <MemoryRouter initialEntries={['/admin/dashboard']}>
      <GlobalCommandPalette>
        <button type="button">Workspace action</button>
        <Routes>
          <Route path="*" element={<LocationView />} />
        </Routes>
      </GlobalCommandPalette>
    </MemoryRouter>,
  );
}

describe('GlobalCommandPalette', () => {
  it('opens globally with Ctrl+K, filters commands, and navigates with the keyboard', async () => {
    const user = userEvent.setup();
    renderPalette();
    const launcher = screen.getByRole('button', { name: /open flagship command panel/i });

    await user.keyboard('{Control>}k{/Control}');
    const search = screen.getByRole('combobox', { name: /search flagship commands/i });
    expect(search).toHaveFocus();

    await user.type(search, 'villas');
    expect(screen.getByRole('option', { name: /Villas.*Properties and housings portfolio/i })).toBeVisible();
    await user.keyboard('{Enter}');

    await waitFor(() => expect(screen.getByLabelText('Current route')).toHaveTextContent('/admin/housings'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(launcher).toHaveFocus());
  });

  it('supports Arrow, Home, End, Enter and instant route selection', async () => {
    const user = userEvent.setup();
    renderPalette();

    await user.click(screen.getByRole('button', { name: /open flagship command panel/i }));
    const search = screen.getByRole('combobox');
    await user.keyboard('{End}{Enter}');

    await waitFor(() => expect(screen.getByLabelText('Current route')).toHaveTextContent('/admin/diagnostics/permission-simulator'));
    expect(search).not.toBeInTheDocument();
  });

  it('restores focus to the launcher after Escape', async () => {
    const user = userEvent.setup();
    renderPalette();
    const launcher = screen.getByRole('button', { name: /open flagship command panel/i });

    await user.click(launcher);
    expect(screen.getByRole('combobox')).toHaveFocus();
    await user.keyboard('{Escape}');

    await waitFor(() => expect(launcher).toHaveFocus());
  });

  it('shows a useful empty-search state', async () => {
    const user = userEvent.setup();
    renderPalette();
    await user.keyboard('{Control>}k{/Control}');
    await user.type(screen.getByRole('combobox'), 'destination-that-does-not-exist');
    expect(screen.getByRole('status')).toHaveTextContent(/No shortcut found/i);
  });

  it('restores focus after mouse command selection', async () => {
    const user = userEvent.setup();
    renderPalette();
    const opener = screen.getByRole('button', { name: 'Workspace action' });
    opener.focus();
    await user.keyboard('{Control>}k{/Control}');
    await user.click(screen.getByRole('option', { name: /Devices.*Physical hardware fleet/i }));
    await waitFor(() => expect(screen.getByLabelText('Current route')).toHaveTextContent('/admin/devices'));
    await waitFor(() => expect(opener).toHaveFocus());
  });
});
