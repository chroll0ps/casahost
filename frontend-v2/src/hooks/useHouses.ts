'use client';

import { useQuery } from '@tanstack/react-query';
import { services } from '@/lib/services';
import { House } from '@/types/domain';

export const houseKeys = {
  all: ['houses'] as const,
  byOwner: (ownerId: string) => [...houseKeys.all, 'owner', ownerId] as const,
  detail: (id: string) => [...houseKeys.all, 'detail', id] as const,
};

export function useHouses(ownerId: string) {
  return useQuery<House[]>({
    queryKey: houseKeys.byOwner(ownerId),
    queryFn: () => services.houseRepository.getHousesByOwnerId(ownerId),
    enabled: !!ownerId,
  });
}

export function useHouse(id: string) {
  return useQuery<House>({
    queryKey: houseKeys.detail(id),
    queryFn: () => services.houseRepository.getHouseById(id),
    enabled: !!id,
    retry: false,
  });
}
