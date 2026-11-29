/**
 * CASAHOST Owner Mobile — Room Feature Hooks
 * 
 * Provides TanStack Query hooks with property-scoped isolation.
 */

import { useQuery, useQueryClient, UseQueryResult } from '@tanstack/react-query';
import { roomService } from '../services/room-service';
import { OwnerRoomDto } from '../types/room';

export const roomKeys = {
  all: ['owner', 'rooms'] as const,
  byProperty: (propertyId: number) => ['owner', 'properties', propertyId, 'rooms'] as const,
  detail: (roomId: number) => ['owner', 'rooms', roomId] as const,
};

export function useOwnerRooms(propertyId: number | null): UseQueryResult<OwnerRoomDto[], Error> {
  return useQuery({
    queryKey: roomKeys.byProperty(propertyId ?? 0),
    queryFn: () => roomService.getRoomsForProperty(propertyId!),
    enabled: propertyId != null && propertyId > 0,
    staleTime: 2 * 60_000,
  });
}

export function useOwnerRoom(roomId: number | null): UseQueryResult<OwnerRoomDto, Error> {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: roomKeys.detail(roomId ?? 0),
    queryFn: () => roomService.getRoomById(roomId!),
    enabled: roomId != null && roomId > 0,
    staleTime: 2 * 60_000,
    placeholderData: () => {
      if (!roomId) return undefined;
      for (const [, rooms] of queryClient.getQueriesData<OwnerRoomDto[]>({ queryKey: ['owner', 'properties'] })) {
        if (!Array.isArray(rooms)) continue;
        const room = rooms.find((candidate) => candidate?.id === roomId);
        if (room) return room;
      }
      return undefined;
    },
  });
}
