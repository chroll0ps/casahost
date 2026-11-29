import { describe, expect, it } from 'vitest';
import { filterProperties, propertyConnectivity } from './propertyDirectory';
import type { Device, House } from '@/types/domain';

const properties: House[] = [
  { id: 'a', name: 'Atlas', address: 'Rabat', status: 'active', rooms: [] },
  { id: 'b', name: 'Bay', address: 'Casablanca', status: 'inactive', rooms: [] },
];
describe('property directory derivations', () => {
  it('combines authorized local search, exact location and administrative status', () => {
    expect(filterProperties(properties, { search: '  ATLAS ', status: 'active', location: 'Rabat', sort: 'name' }).map((property) => property.id)).toEqual(['a']);
    expect(filterProperties(properties, { search: '', status: 'active', location: 'Casablanca', sort: 'name' })).toEqual([]);
    expect(properties[0].id).toBe('a');
  });
  it('sorts a copy without changing source records', () => {
    expect(filterProperties(properties, { search: '', status: 'all', location: 'all', sort: 'name-desc' }).map((property) => property.id)).toEqual(['b', 'a']);
    expect(properties.map((property) => property.id)).toEqual(['a', 'b']);
  });
  it('never equates active properties or missing devices with online connectivity', () => {
    expect(propertyConnectivity(undefined).label).toBe('Unknown');
    expect(propertyConnectivity([]).label).toBe('Unknown');
    const device = { id: 'd', name: 'Test device', type: 'sensor', roomId: 'r', properties: {}, status: 'online' } satisfies Device;
    expect(propertyConnectivity([device]).label).toBe('Online');
    expect(propertyConnectivity([device], true).label).toBe('Unknown');
    expect(propertyConnectivity([device, { ...device, id: 'd2', status: 'offline' }]).label).toBe('Partial');
    expect(propertyConnectivity([{ ...device, status: 'offline' }]).label).toBe('Offline');
  });
});
