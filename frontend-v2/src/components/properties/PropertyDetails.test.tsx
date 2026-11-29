import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PropertyDetailsPage from '@/app/(owner)/properties/[id]/page';

const state = vi.hoisted(() => ({ denied: false }));
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'test-property' }) }));
vi.mock('@/hooks/useDeviceCommand', () => ({ useDeviceCommand: () => ({ status: 'IDLE', execute: vi.fn(), isLoading: false, isError: false, isSuccess: false }) }));
vi.mock('@/hooks/useHouses', () => ({ useHouse: () => ({ data: state.denied ? undefined : { id: 'test-property', name: 'Test property', address: 'Test location', status: 'active' }, isError: state.denied, isLoading: false, refetch: vi.fn() }) }));
vi.mock('@/hooks/useOwnerProperty', () => ({ useOwnerProperty: () => ({ houses: [], selectedPropertyId: undefined, setSelectedPropertyId: vi.fn() }) }));
vi.mock('@/hooks/useRooms', () => ({ useRoomsByProperty: () => ({ data: state.denied ? [] : [{ id: 'indoor-room', houseId: 'test-property', name: 'Indoor test room', type: 'bedroom' }, { id: 'outdoor-room', houseId: 'test-property', name: 'Outdoor test room', type: 'exterior' }], isSuccess: !state.denied, isPending: false }) }));
vi.mock('@/hooks/useDevices', () => ({ useDevicesByProperty: () => ({ data: state.denied ? [] : [{ id: 'light-a', name: 'Entry light', roomId: 'indoor-room', propertyId: 'test-property', type: 'lighting', status: 'online', capabilities: ['POWER'], properties: {}, permissions: { canView: true, canControl: true, allowedCommands: ['TURN_ON', 'TURN_OFF'] } }, { id: 'bad-hvac', name: 'Study climate', roomId: 'indoor-room', propertyId: 'test-property', type: 'hvac', status: 'online', capabilities: ['READ'], properties: {}, permissions: { canView: true, canControl: true, allowedCommands: ['POWER'] } }], isSuccess: !state.denied }) }));
vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: { content: [] }, isSuccess: true }) }));
afterEach(() => { cleanup(); state.denied = false; });
describe('Property detail reference composition', () => {
  it('preserves all operations and rail sections without fabricated stays/reviews', () => {
    render(<PropertyDetailsPage />);
    for (const title of ['Property Operations Overview', 'Quick Controls', 'Favorite Rooms', 'Recent Activity', 'Upcoming Guest Stay', 'Guest Experience', 'Guest Satisfaction', 'Property Highlights']) expect(screen.getByRole('heading', { name: title })).toBeTruthy();
    expect(screen.getByText('No review data')).toBeTruthy();
    expect(screen.getByText('Stay data unavailable')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open live overview' })).toHaveAttribute('href', '#property-operations');
    expect(screen.getByRole('button', { name: 'Next photo unavailable' })).toBeDisabled();
  });
  it('filters rooms, switches list view, and embeds controls for actual available devices', () => {
    render(<PropertyDetailsPage />);
    expect(screen.getByText('Indoor test room')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Outdoor (1)' }));
    expect(screen.queryByText('Indoor test room')).toBeNull();
    expect(screen.getByText('Outdoor test room')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Room list view' }));
    expect(screen.getByRole('button', { name: 'Room list view' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Controls for Entry light')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Open device controls/ })).toBeNull();
  });
  it('keeps geometry and avoids resource controls for unavailable property routes', () => {
    state.denied = true;
    render(<PropertyDetailsPage />);
    expect(screen.getByRole('alert')).toHaveTextContent('unavailable or you do not have access');
    expect(screen.getByRole('heading', { name: 'Guest Experience' })).toBeTruthy();
    expect(screen.queryByLabelText('Controls for Entry light')).toBeNull();
  });
});
