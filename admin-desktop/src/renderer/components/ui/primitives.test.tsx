import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { Button } from './button';
import { ImageUploader, MAX_IMAGE_SIZE_BYTES } from './image-uploader';
import { DropdownMenu, Modal, Popover } from './overlays';
import { Switch } from './selection-controls';

function ModalHarness() {
  const [open, setOpen] = useState(false);
  return <><Button onClick={() => setOpen(true)}>Open inspection</Button><Modal open={open} onOpenChange={setOpen} title="Inspection modal" description="Keyboard-safe dialog content." /></>;
}

describe('critical design system primitives', () => {
  it('exposes switch semantics and updates its checked state', async () => {
    const user = userEvent.setup();
    render(<Switch label="Live updates" />);
    const control = screen.getByRole('switch', { name: 'Live updates' });
    expect(control).not.toBeChecked();
    await user.click(control);
    expect(control).toBeChecked();
  });

  it('opens and dismisses an accessible modal', async () => {
    const user = userEvent.setup();
    render(<ModalHarness />);
    await user.click(screen.getByRole('button', { name: 'Open inspection' }));
    expect(screen.getByRole('dialog', { name: 'Inspection modal' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Close modal' }));
    expect(screen.queryByRole('dialog', { name: 'Inspection modal' })).not.toBeInTheDocument();
  });

  it('opens a popover without nested controls and restores trigger focus on Escape', async () => {
    const user = userEvent.setup();
    render(<Popover triggerLabel="Open guidance" title="Token guidance">Use semantic tokens.</Popover>);
    const trigger = screen.getByRole('button', { name: 'Open guidance' });
    expect(trigger.querySelector('button')).toBeNull();
    await user.click(trigger);
    const popover = screen.getByRole('dialog', { name: 'Token guidance' });
    expect(popover).toBeVisible();
    popover.focus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Token guidance' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('supports arrow navigation and Escape focus restoration in dropdown menus', async () => {
    const user = userEvent.setup();
    render(<DropdownMenu label="Choose density" items={[{ id: 'compact', label: 'Compact' }, { id: 'comfortable', label: 'Comfortable' }]} onSelect={() => undefined} />);
    const trigger = screen.getByRole('button', { name: 'Choose density' });
    trigger.focus();
    await user.keyboard('{ArrowDown}');
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Compact' })).toHaveFocus());
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Comfortable' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('rejects unsupported uploader file types with accessible feedback', () => {
    render(<ImageUploader />);
    const input = screen.getByLabelText(/Choose an approved image/i);
    fireEvent.change(input, { target: { files: [new File(['content'], 'notes.txt', { type: 'text/plain' })] } });
    expect(screen.getByRole('alert')).toHaveTextContent('Unsupported file type');
    expect(input).toHaveValue('');
  });

  it('rejects images larger than the advertised 10 MB limit', () => {
    render(<ImageUploader />);
    const input = screen.getByLabelText(/Choose an approved image/i);
    const oversized = new File([new Uint8Array(MAX_IMAGE_SIZE_BYTES + 1)], 'villa.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [oversized] } });
    expect(screen.getByRole('alert')).toHaveTextContent('larger than 10 MB');
    expect(screen.queryByText(/Ready to upload/)).not.toBeInTheDocument();
  });
});
