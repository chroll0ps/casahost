import type { Device, House } from '@/types/domain';

export type PropertyFilters = { search: string; status: string; location: string; sort: 'name' | 'name-desc' | 'status' };
export function filterProperties(properties: House[], filters: PropertyFilters) {
  const search = filters.search.trim().toLocaleLowerCase();
  return properties.filter((property) => `${property.name} ${property.address}`.toLocaleLowerCase().includes(search) && (filters.status === 'all' || property.status === filters.status) && (filters.location === 'all' || property.address === filters.location)).sort((a, b) => filters.sort === 'status' ? a.status.localeCompare(b.status) || a.name.localeCompare(b.name) : filters.sort === 'name-desc' ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name));
}
export function propertyConnectivity(devices: Device[] | undefined, unavailable = false) {
  if (unavailable || !devices?.length) return { label: 'Unknown', tone: 'unknown', online: undefined } as const;
  const online = devices.filter((device) => device.status === 'online').length;
  return { label: online === devices.length ? 'Online' : online === 0 ? 'Offline' : 'Partial', tone: online === devices.length ? 'online' : online === 0 ? 'offline' : 'partial', online } as const;
}
