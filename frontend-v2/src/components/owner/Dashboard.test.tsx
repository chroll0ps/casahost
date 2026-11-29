import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DashboardPage from '@/app/(owner)/dashboard/page';

const state = vi.hoisted(() => ({ loading: false, error: null as Error | null }));
vi.mock('@/hooks/useOwnerProperty', () => ({ useOwnerProperty: () => ({ houses: [], selectedProperty: undefined, selectedPropertyId: undefined, isLoading: state.loading, error: state.error, refetch: vi.fn() }) }));
vi.mock('@/hooks/useRooms', () => ({ useRoomsByProperty: () => ({ data: undefined, isSuccess: false, isPending: false }) }));
vi.mock('@/hooks/useDevices', () => ({ useDevicesByProperty: () => ({ data: undefined, isSuccess: false, isPending: false }) }));
vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: undefined, isSuccess: false, isPending: false }) }));
afterEach(() => { cleanup(); state.loading = false; state.error = null; });
describe('Owner dashboard reference geometry states', () => {
  it('keeps every reference panel and the right rail when no properties are assigned', () => {
    render(<DashboardPage />);
    for (const name of ['Owner Command Center', 'Access Activity', 'Property Snapshot', 'Guest Access Overview', 'Pass Status', 'Recent Property Activity', 'Quick Actions', 'Today’s Arrivals & Departures', 'Smart Suggestions']) expect(screen.getByRole('heading', { name })).toBeTruthy();
    expect(screen.getByText('No properties assigned')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Create Guest Pass/ })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Open portfolio' })).toHaveAttribute('href', '/properties');
    expect(screen.getAllByText('Information unavailable').length).toBeGreaterThan(0);
  });
  it('keeps the shell panels while loading', () => {
    state.loading = true;
    render(<DashboardPage />);
    expect(screen.getByLabelText('Loading metric')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Quick Actions' })).toBeTruthy();
  });
  it('never renders backend exception details', () => {
    state.error = new Error('SQL secret stack trace');
    render(<DashboardPage />);
    expect(screen.getByRole('alert')).toHaveTextContent('Your properties could not be loaded');
    expect(screen.queryByText(/SQL secret/)).toBeNull();
    expect(screen.getByRole('heading', { name: 'Guest Access Overview' })).toBeTruthy();
  });
});
