'use client';

import { useQuery } from '@tanstack/react-query';
import { services } from '@/lib/services';
import { Device } from '@/types/domain';
import { deviceKeys } from '@/lib/realtime/realtime-cache-updaters';

export function useDevicesByProperty(propertyId: string) {
  return useQuery<Device[]>({
    queryKey: deviceKeys.byProperty(propertyId),
    queryFn: () => services.deviceRepository.getDevicesByHouseId(propertyId),
    enabled: !!propertyId,
  });
}

export function useDevice(id: string) {
  return useQuery<Device>({
    queryKey: deviceKeys.detail(id),
    queryFn: () => services.deviceRepository.getDeviceById(id),
    enabled: !!id,
  });
}

export function useDevicesByRoom(roomId: string) {
  return useQuery<Device[]>({
    queryKey: deviceKeys.byRoom(roomId),
    queryFn: () => services.deviceRepository.getDevicesByRoomId(roomId),
    enabled: !!roomId,
  });
}
