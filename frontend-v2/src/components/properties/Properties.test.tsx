import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PropertiesPage from '@/app/(owner)/properties/page';

const state = vi.hoisted(() => ({ empty: true, error: null as Error | null, select: vi.fn() }));
vi.mock('@/hooks/useOwnerProperty', () => ({ useOwnerProperty: () => ({ houses: state.empty ? [] : Array.from({ length: 7 }, (_, index) => ({ id: `test-${index}`, name: `Property ${index}`, address: index % 2 ? 'Rabat' : 'Casablanca', status: 'active', rooms: [] })), selectedProperty: undefined, isLoading: false, error: state.error, setSelectedPropertyId: state.select, refetch: vi.fn() }) }));
vi.mock('@/hooks/useRooms', () => ({ useRoomsByProperty: () => ({ data: [], isSuccess: true }) }));
vi.mock('@/hooks/useDevices', () => ({ useDevicesByProperty: () => ({ data: [], isSuccess: true }) }));
afterEach(() => { cleanup(); state.empty = true; state.error = null; state.select.mockClear(); });
describe('Properties reference workspace', () => {
  it('preserves the toolbar and contextual rail without fabricated empty-state cards', () => {
    render(<PropertiesPage />);
    expect(screen.getByRole('heading', { name: 'No properties assigned' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Selected Property' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Quick Stats' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Filter location' })).toBeTruthy();
    expect(screen.queryAllByRole('article')).toHaveLength(0);
    expect(screen.getByRole('button', { name: /View Live 3D/ })).toBeDisabled();
  });
  it('supports bounded pagination, real list/grid switching and selection', () => {
    state.empty = false;
    render(<PropertiesPage />);
    expect(screen.getAllByRole('article')).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Select Property 6' }));
    expect(state.select).toHaveBeenCalledWith('test-6');
    fireEvent.click(screen.getByRole('button', { name: 'List view' }));
    expect(screen.getByRole('button', { name: 'List view' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(screen.getByRole('textbox', { name: 'Search properties' }), { target: { value: 'Property 0' } });
    expect(screen.getByRole('button', { name: 'Select Property 0' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Select Property 6' })).toBeNull();
  });
  it('shows only a safe error and keeps the selected-property panel', () => {
    state.error = new Error('secret SQL exception');
    render(<PropertiesPage />);
    expect(screen.getByRole('alert')).toHaveTextContent('Properties unavailable');
    expect(screen.queryByText(/secret SQL/)).toBeNull();
    expect(screen.getByRole('heading', { name: 'Property Settings' })).toBeTruthy();
  });
});
