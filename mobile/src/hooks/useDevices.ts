/**
 * CASAHOST Owner Mobile — Device Feature Hooks
 * 
 * Provides TanStack Query hooks for real property and room devices.
 */

import { useQuery, useQueryClient, UseQueryResult } from '@tanstack/react-query';
import { deviceService } from '../services/device-service';
import { OwnerDeviceDto } from '../types/device';
import { useFocusedPollingInterval } from './useFocusedPolling';
import { deviceKeys } from '../state/device-keys';
import { useOwnerRealtimeStatus } from '../realtime/owner-realtime';
import { findCachedDevice, rememberDeviceQueryData } from '../state/device-cache';

export { deviceKeys } from '../state/device-keys';

const REALTIME_DEVICE_STALE_MS = 5 * 60_000;
const FALLBACK_DEVICE_STALE_MS = 15_000;

function useDeviceQueryPolicy(fallbackMs: number): { refetchInterval: number | false; staleTime: number } {
  const realtimeStatus = useOwnerRealtimeStatus();
  // A healthy multiplexed stream owns live deltas. REST remains the snapshot
  // and recovery path, not a periodic background poll while SSE is healthy.
  const fallbackInterval = useFocusedPollingInterval(fallbackMs);
  return {
    refetchInterval: realtimeStatus === 'CONNECTED' ? false : fallbackInterval,
    staleTime: realtimeStatus === 'CONNECTED' ? REALTIME_DEVICE_STALE_MS : FALLBACK_DEVICE_STALE_MS,
  };
}

export function useOwnerDevices(): UseQueryResult<OwnerDeviceDto[], Error> {
  const { refetchInterval, staleTime } = useDeviceQueryPolicy(5000);
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: deviceKeys.all,
    queryFn: async () => {
      const devices = await deviceService.getAllOwnerDevices();
      rememberDeviceQueryData(queryClient, deviceKeys.all, devices);
      return devices;
    },
    refetchInterval,
    refetchIntervalInBackground: false,
    staleTime,
  });
}

export function useOwnerDeviceDetail(deviceId: number | null): UseQueryResult<OwnerDeviceDto, Error> {
  const queryClient = useQueryClient();
  const { refetchInterval, staleTime } = useDeviceQueryPolicy(3000);
  return useQuery({
    queryKey: deviceKeys.detail(deviceId ?? 0),
    queryFn: async () => {
      const device = await deviceService.getOwnerDeviceDetail(deviceId!);
      rememberDeviceQueryData(queryClient, deviceKeys.detail(deviceId!), device);
      return device;
    },
    enabled: deviceId != null && deviceId > 0,
    refetchInterval,
    refetchIntervalInBackground: false,
    staleTime,
    placeholderData: () => deviceId ? findCachedDevice(queryClient, deviceId) : undefined,
  });
}

export function useOwnerPropertyDevices(propertyId: number | null): UseQueryResult<OwnerDeviceDto[], Error> {
  const { refetchInterval, staleTime } = useDeviceQueryPolicy(5000);
  const queryClient = useQueryClient();
  const queryKey = deviceKeys.byProperty(propertyId ?? 0);
  return useQuery({
    queryKey,
    queryFn: async () => {
      const devices = await deviceService.getDevicesForProperty(propertyId!);
      rememberDeviceQueryData(queryClient, queryKey, devices);
      return devices;
    },
    enabled: propertyId != null && propertyId > 0,
    refetchInterval,
    refetchIntervalInBackground: false,
    staleTime,
  });
}

export function useOwnerRoomDevices(roomId: number | null): UseQueryResult<OwnerDeviceDto[], Error> {
  const queryClient = useQueryClient();
  const { refetchInterval, staleTime } = useDeviceQueryPolicy(4000);
  const queryKey = deviceKeys.byRoom(roomId ?? 0);
  return useQuery({
    queryKey,
    queryFn: async () => {
      const devices = await deviceService.getDevicesForRoom(roomId!);
      rememberDeviceQueryData(queryClient, queryKey, devices);
      return devices;
    },
    enabled: roomId != null && roomId > 0,
    refetchInterval,
    refetchIntervalInBackground: false,
    staleTime,
    placeholderData: () => {
      if (!roomId) return undefined;
      for (const [, list] of queryClient.getQueriesData<OwnerDeviceDto[]>({ queryKey: ['owner', 'properties'] })) {
        if (!Array.isArray(list)) continue;
        const roomDevices = list.filter((device) => device?.roomId === roomId);
        if (roomDevices.length > 0) return roomDevices;
      }
      return undefined;
    },
  });
}

/** Uses the narrowest cached/query scope supplied by navigation. */
export function useOwnerScopedDevices(
  roomId: number | null,
  propertyId: number | null,
): UseQueryResult<OwnerDeviceDto[], Error> {
  const { refetchInterval, staleTime } = useDeviceQueryPolicy(5000);
  const queryClient = useQueryClient();
  const queryKey = roomId && roomId > 0
    ? deviceKeys.byRoom(roomId)
    : propertyId && propertyId > 0
      ? deviceKeys.byProperty(propertyId)
      : deviceKeys.all;
  return useQuery({
    queryKey,
    queryFn: async () => {
      const devices = roomId && roomId > 0
        ? await deviceService.getDevicesForRoom(roomId)
        : propertyId && propertyId > 0
          ? await deviceService.getDevicesForProperty(propertyId)
          : await deviceService.getAllOwnerDevices();
      rememberDeviceQueryData(queryClient, queryKey, devices);
      return devices;
    },
    refetchInterval,
    refetchIntervalInBackground: false,
    staleTime,
  });
}
