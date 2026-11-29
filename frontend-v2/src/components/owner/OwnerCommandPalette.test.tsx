import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { OwnerCommandPalette } from './OwnerCommandPalette';
import { filterRecentNavigation } from './owner-navigation';
import { useAuthStore } from '@/lib/stores/useAuthStore';

const { push, rooms, devices, scenes, guestResult } = vi.hoisted(() => ({
  push: vi.fn(),
  rooms: { data: [{ id: 'room-a', houseId: 'property-a', name: 'Reading room' }, { id: 'foreign', houseId: 'property-b', name: 'Foreign room' }], isError: false, isFetching: false, refetch: vi.fn() },
  devices: { data: [{ id: 'device-a', propertyId: 'property-a', name: 'Reading lamp' }, { id: 'hidden', propertyId: 'property-a', name: 'Hidden lamp', permissions: { canView: false } }], isError: false, isFetching: false, refetch: vi.fn() },
  scenes: { data: [{ id: 'scene-a', propertyId: 'property-a', name: 'Reading scene' }], isError: false, isFetching: false, refetch: vi.fn() },
  guestResult: { data: [{ id: 1, propertyId: 'property-a', displayName: 'Reading guest' }], isError: false, isFetching: false, refetch: vi.fn() },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/hooks/useOwnerProperty', () => ({ useOwnerProperty: () => ({ houses: [{ id: 'property-a', name: 'Reading property', address: 'Test address' }], selectedPropertyId: 'property-a', setSelectedPropertyId: vi.fn(), user: { id: 'test-owner' }, isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/hooks/useRooms', () => ({ useRoomsByProperty: () => rooms }));
vi.mock('@/hooks/useDevices', () => ({ useDevicesByProperty: () => devices }));
vi.mock('@/hooks/useScenes', () => ({ useScenes: () => scenes }));
vi.mock('@tanstack/react-query', () => ({ useQuery: () => guestResult }));

afterEach(() => { cleanup(); localStorage.clear(); push.mockClear(); rooms.isError = false; useAuthStore.setState({ context: { userId: '', tenantId: '', permissions: [], memberships: [] } }); });

describe('Owner command palette', () => {
  it.each([{ ctrlKey: true }, { metaKey: true }])('opens from platform shortcut and restores focus on Escape (%o)', async (modifiers) => {
    render(<OwnerCommandPalette />);
    const trigger = screen.getByRole('button', { name: 'Search workspace' });
    trigger.focus();
    fireEvent.keyDown(window, { key: 'k', ...modifiers });
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Search commands and resources' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search commands and resources' }), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(trigger).toHaveFocus();
  });
  it('supports click, arrow navigation and Enter without any resource mutation', async () => {
    render(<OwnerCommandPalette />);
    fireEvent.click(screen.getByRole('button', { name: 'Search workspace' }));
    const input = await screen.findByRole('combobox', { name: 'Search commands and resources' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/properties');
  });
  it('searches returned resources, hides cross-property and forbidden device records', async () => {
    render(<OwnerCommandPalette />);
    fireEvent.click(screen.getByRole('button', { name: 'Search workspace' }));
    const input = await screen.findByRole('combobox', { name: 'Search commands and resources' });
    fireEvent.change(input, { target: { value: 'Reading' } });
    expect(screen.getByText('Reading room')).toBeTruthy();
    expect(screen.getByText('Reading lamp')).toBeTruthy();
    expect(screen.getByText('Reading scene')).toBeTruthy();
    expect(screen.getByText('Reading guest')).toBeTruthy();
    fireEvent.change(input, { target: { value: 'Foreign' } });
    expect(screen.queryByText('Foreign room')).toBeNull();
    fireEvent.change(input, { target: { value: 'Hidden' } });
    expect(screen.queryByText('Hidden lamp')).toBeNull();
    expect(screen.getByText(/No matches found/)).toBeTruthy();
  });
  it('suppresses explicit DENY claims and stale failed resource data', async () => {
    rooms.isError = true;
    useAuthStore.setState({ context: { userId: '', tenantId: '', memberships: [], permissions: [{ capability: 'canViewDevice', scope: 'DEVICE', effect: 'DENY', resourceId: 'device-a' }] } });
    render(<OwnerCommandPalette />);
    fireEvent.click(screen.getByRole('button', { name: 'Search workspace' }));
    fireEvent.change(await screen.findByRole('combobox', { name: 'Search commands and resources' }), { target: { value: 'Reading' } });
    expect(screen.queryByText('Reading lamp')).toBeNull();
    expect(screen.queryByText('Reading room')).toBeNull();
    expect(screen.getByText(/Some resources could not be loaded/)).toBeTruthy();
  });
  it('stores only allowlisted non-secret navigation recents', () => {
    expect(filterRecentNavigation(['/rooms', '/rooms', '/devices/secret-id', 'javascript:alert(1)', { secret: 'value' }, '/settings'])).toEqual(['/rooms', '/settings']);
    expect(filterRecentNavigation(null)).toEqual([]);
  });
});
