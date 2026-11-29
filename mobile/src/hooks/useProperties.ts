/**
 * CASAHOST Owner Mobile — Property Feature Hooks
 * 
 * Provides TanStack Query hooks with in-memory caching and strict key scoping.
 */

import { useQuery, UseQueryResult } from '@tanstack/react-query';
import { propertyService } from '../services/property-service';
import { OwnerPropertyDto } from '../types/property';

export const propertyKeys = {
  all: ['owner', 'properties'] as const,
  detail: (id: number) => ['owner', 'properties', id] as const,
};

export function useOwnerProperties(): UseQueryResult<OwnerPropertyDto[], Error> {
  return useQuery({
    queryKey: propertyKeys.all,
    queryFn: () => propertyService.getProperties(),
    staleTime: 2 * 60_000,
  });
}

export function useOwnerProperty(id: number | null): UseQueryResult<OwnerPropertyDto, Error> {
  return useQuery({
    queryKey: propertyKeys.detail(id ?? 0),
    queryFn: () => propertyService.getPropertyById(id!),
    enabled: id != null && id > 0,
    staleTime: 2 * 60_000,
  });
}
