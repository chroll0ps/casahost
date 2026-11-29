'use client';

import { useQuery } from '@tanstack/react-query';
import { services } from '@/lib/services';
import { Room } from '@/types/domain';

export const roomKeys = {
  all: ['rooms'] as const,
  byProperty: (propertyId: string) => [...roomKeys.all, 'property', propertyId] as const,
  detail: (id: string) => [...roomKeys.all, 'detail', id] as const,
};

export function useRooms() {
  return useQuery<Room[]>({
    queryKey: roomKeys.all,
    queryFn: () => services.roomRepository.getRooms(),
  });
}

export function useRoomsByProperty(propertyId: string) {
  return useQuery<Room[]>({
    queryKey: roomKeys.byProperty(propertyId),
    queryFn: () => services.roomRepository.getRoomsByPropertyId(propertyId),
    enabled: !!propertyId,
  });
}

export function useRoom(id: string) {
  return useQuery<Room>({
    queryKey: roomKeys.detail(id),
    queryFn: () => services.roomRepository.getRoomById(id),
    enabled: !!id,
    retry: false,
  });
}
