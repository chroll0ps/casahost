/**
 * CASAHOST Owner Mobile — Authoritative Device State Cache Patcher
 * 
 * Strict Mandate #6 & #7 adherence:
 * - Central helper to apply fresh OwnerDeviceDto snapshots and bounded
 *   terminal-command projections to TanStack cache.
 * - Safely updates:
 *   1. deviceKeys.detail(updatedDevice.id)
 *   2. deviceKeys.all (OwnerDeviceDto[])
 *   3. deviceKeys.byProperty(updatedDevice.propertyId) (OwnerDeviceDto[])
 *   4. deviceKeys.byRoom(updatedDevice.roomId) (OwnerDeviceDto[])
 * - Zero 'any' usage, verifies exact array shape before mutation.
 * - Pre-terminal optimistic UI values never write through this cache boundary.
 */

import { QueryClient } from '@tanstack/react-query';
import type { QueryKey } from '@tanstack/react-query';
import { OwnerDeviceDto } from '../types/device';
import { deviceKeys } from './device-keys';

type StateRecord = Record<string, unknown>;

const knownDevicesByClient = new WeakMap<QueryClient, Map<number, OwnerDeviceDto>>();
const deviceIdsByQueryByClient = new WeakMap<QueryClient, Map<string, Set<number>>>();

export interface DeviceCacheScope {
  propertyId?: number | null;
  roomId?: number | null;
}

function isStateRecord(value: unknown): value is StateRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isDeviceCacheQueryKey(queryKey: QueryKey): boolean {
  if (queryKey[0] !== 'owner') return false;
  if (queryKey[1] === 'devices') return true;
  return (queryKey[1] === 'properties' || queryKey[1] === 'rooms') && queryKey[3] === 'devices';
}

function indexedDevices(queryClient: QueryClient): Map<number, OwnerDeviceDto> {
  let devices = knownDevicesByClient.get(queryClient);
  if (!devices) {
    devices = new Map();
    knownDevicesByClient.set(queryClient, devices);
  }
  return devices;
}

function queryMembership(queryClient: QueryClient): Map<string, Set<number>> {
  let membership = deviceIdsByQueryByClient.get(queryClient);
  if (!membership) {
    membership = new Map();
    deviceIdsByQueryByClient.set(queryClient, membership);
  }
  return membership;
}

function hasOtherMembership(
  membership: Map<string, Set<number>>,
  excludedQueryKey: string,
  deviceId: number,
): boolean {
  for (const [queryKey, ids] of membership) {
    if (queryKey !== excludedQueryKey && ids.has(deviceId)) return true;
  }
  return false;
}

/** Indexes one authorized canonical device returned by a device endpoint. */
export function rememberDeviceCacheItem(queryClient: QueryClient, device: OwnerDeviceDto): void {
  if (!device || !Number.isInteger(device.id) || device.id <= 0 || device.canView === false) return;
  indexedDevices(queryClient).set(device.id, device);
}

/**
 * Indexes data when a canonical device query resolves. Realtime event routing
 * then uses an O(1) exact-device lookup instead of scanning the whole query
 * cache for every frame.
 */
export function rememberDeviceQueryData(queryClient: QueryClient, queryKey: QueryKey, data: unknown): void {
  if (!isDeviceCacheQueryKey(queryKey)) return;
  const devices = indexedDevices(queryClient);
  const membership = queryMembership(queryClient);
  const membershipKey = JSON.stringify(queryKey);
  const list = Array.isArray(data) ? data : isStateRecord(data) ? [data] : [];
  const nextDevices = list.filter((value): value is OwnerDeviceDto =>
    isStateRecord(value)
    && Number.isInteger(value.id)
    && Number(value.id) > 0
    && value.canView !== false
  );
  const nextIds = new Set(nextDevices.map((device) => device.id));
  const previousIds = membership.get(membershipKey);
  previousIds?.forEach((id) => {
    if (!nextIds.has(id) && !hasOtherMembership(membership, membershipKey, id)) devices.delete(id);
  });
  nextDevices.forEach((device) => devices.set(device.id, device));
  membership.set(membershipKey, nextIds);
}

/** Seeds the exact-device index once when the app-level SSE bridge attaches. */
export function indexExistingDeviceCaches(queryClient: QueryClient): void {
  queryClient.getQueryCache().getAll().forEach((query) => {
    if (isDeviceCacheQueryKey(query.queryKey)) {
      rememberDeviceQueryData(queryClient, query.queryKey, query.state.data);
    }
  });
}

/** Removes membership when a query is garbage-collected or the user logs out. */
export function forgetDeviceCacheQuery(queryClient: QueryClient, queryKey: QueryKey): void {
  if (!isDeviceCacheQueryKey(queryKey)) return;
  const membership = queryMembership(queryClient);
  const membershipKey = JSON.stringify(queryKey);
  const previousIds = membership.get(membershipKey);
  membership.delete(membershipKey);
  if (!previousIds) return;
  const devices = indexedDevices(queryClient);
  previousIds.forEach((id) => {
    if (!hasOtherMembership(membership, membershipKey, id)) devices.delete(id);
  });
}

export function clearDeviceCacheIndex(queryClient: QueryClient): void {
  knownDevicesByClient.get(queryClient)?.clear();
  deviceIdsByQueryByClient.get(queryClient)?.clear();
}

export function getIndexedAuthorizedDevice(
  queryClient: QueryClient,
  deviceId: number,
): OwnerDeviceDto | undefined {
  const device = indexedDevices(queryClient).get(deviceId);
  return device?.canView === false ? undefined : device;
}

function projectTerminalCommandState(
  statePayload: string | null | undefined,
  capabilityCode: string,
  parameters?: Record<string, unknown>,
): string | null {
  let root: StateRecord;
  try {
    const parsed: unknown = JSON.parse(statePayload || '{}');
    if (!isStateRecord(parsed)) return null;
    root = parsed;
  } catch {
    return null;
  }

  const envelopedState = isStateRecord(root.state) ? root.state : null;
  const state = envelopedState ?? root;
  const nextState: StateRecord = { ...state };
  const setExistingOr = (candidates: string[], fallback: string, value: unknown) => {
    const key = candidates.find((candidate) => Object.prototype.hasOwnProperty.call(state, candidate)) ?? fallback;
    nextState[key] = value;
  };
  let projected = true;

  switch (capabilityCode.toUpperCase()) {
    case 'TURN_ON':
    case 'TURN_OFF': {
      const on = capabilityCode.toUpperCase() === 'TURN_ON';
      setExistingOr(['power', 'state', 'status'], 'isOn', on ? 'ON' : 'OFF');
      // The normalized Owner DTO accepts booleans for its direct isOn field.
      if (!['power', 'state', 'status'].some((key) => Object.prototype.hasOwnProperty.call(state, key))) {
        nextState.isOn = on;
      }
      break;
    }
    case 'LOCK':
    case 'UNLOCK': {
      const locked = capabilityCode.toUpperCase() === 'LOCK';
      setExistingOr(['lockState', 'locked'], 'isLocked', locked ? 'LOCKED' : 'UNLOCKED');
      if (!['lockState', 'locked'].some((key) => Object.prototype.hasOwnProperty.call(state, key))) {
        nextState.isLocked = locked;
      }
      break;
    }
    case 'OPEN':
    case 'CLOSE': {
      const open = capabilityCode.toUpperCase() === 'OPEN';
      nextState.position = open ? 100 : 0;
      nextState.isOpen = open;
      break;
    }
    case 'SET_POSITION':
    case 'SET_BRIGHTNESS': {
      const key = capabilityCode.toUpperCase() === 'SET_POSITION' ? 'position' : 'brightness';
      const value = parameters?.[key];
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100) nextState[key] = value;
      else projected = false;
      break;
    }
    case 'SET_TEMPERATURE': {
      const value = parameters?.temperature;
      if (typeof value === 'number' && Number.isFinite(value)) {
        setExistingOr(['targetTemperature'], 'temperature', value);
      } else projected = false;
      break;
    }
    case 'SET_MODE': {
      const value = parameters?.mode;
      if (typeof value === 'string' && value.trim()) nextState.mode = value;
      else projected = false;
      break;
    }
    case 'SET_FAN_SPEED': {
      const value = parameters?.fanSpeed ?? parameters?.speed;
      if (typeof value === 'string' && value.trim()) nextState.fanSpeed = value;
      else projected = false;
      break;
    }
    default:
      projected = false;
  }

  if (!projected) return null;
  return JSON.stringify(envelopedState ? { ...root, state: nextState } : nextState);
}

function updateCachedDeviceList(
  queryClient: QueryClient,
  queryKey: readonly unknown[],
  updatedDevice: OwnerDeviceDto,
): boolean {
  if (!queryClient.getQueryState(queryKey)) return false;
  let foundDevice = false;
  queryClient.setQueryData<OwnerDeviceDto[]>(queryKey, (oldList) => {
    if (!Array.isArray(oldList)) return oldList;
    let changed = false;
    const next = oldList.map((device) => {
      if (device.id !== updatedDevice.id) return device;
      changed = true;
      foundDevice = true;
      return updatedDevice;
    });
    return changed ? next : oldList;
  });
  return foundDevice;
}

function replaceDeviceAcrossCaches(queryClient: QueryClient, updatedDevice: OwnerDeviceDto): void {
  const deviceId = updatedDevice.id;
  const detailKey = deviceKeys.detail(deviceId);
  const detail = queryClient.getQueryData<OwnerDeviceDto>(detailKey);
  let foundDevice = false;
  if (detail?.id === deviceId) {
    queryClient.setQueryData<OwnerDeviceDto>(detailKey, updatedDevice);
    foundDevice = true;
  }
  foundDevice = updateCachedDeviceList(queryClient, deviceKeys.all, updatedDevice) || foundDevice;
  if (typeof updatedDevice.propertyId === 'number' && updatedDevice.propertyId > 0) {
    foundDevice = updateCachedDeviceList(queryClient, deviceKeys.byProperty(updatedDevice.propertyId), updatedDevice) || foundDevice;
  }
  if (typeof updatedDevice.roomId === 'number' && updatedDevice.roomId > 0) {
    foundDevice = updateCachedDeviceList(queryClient, deviceKeys.byRoom(updatedDevice.roomId), updatedDevice) || foundDevice;
  }
  if (foundDevice) rememberDeviceCacheItem(queryClient, updatedDevice);
}

/** Finds one cached device without flattening every query payload. */
export function findCachedDevice(
  queryClient: QueryClient,
  deviceId: number,
  scope: DeviceCacheScope = {},
): OwnerDeviceDto | undefined {
  const detail = queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(deviceId));
  if (detail?.id === deviceId) return detail;
  const indexed = getIndexedAuthorizedDevice(queryClient, deviceId);
  if (indexed) return indexed;

  const directLists = [
    scope.propertyId ? queryClient.getQueryData<OwnerDeviceDto[]>(deviceKeys.byProperty(scope.propertyId)) : undefined,
    scope.roomId ? queryClient.getQueryData<OwnerDeviceDto[]>(deviceKeys.byRoom(scope.roomId)) : undefined,
    queryClient.getQueryData<OwnerDeviceDto[]>(deviceKeys.all),
  ];
  for (const list of directLists) {
    const found = Array.isArray(list) ? list.find((device) => device.id === deviceId) : undefined;
    if (found) return found;
  }

  // Screen-entry compatibility path for a cache populated outside the
  // canonical device hooks. Realtime dispatch itself uses the O(1) index.
  for (const query of queryClient.getQueryCache().getAll()) {
    if (!isDeviceCacheQueryKey(query.queryKey)) continue;
    const data = query.state.data;
    const list = Array.isArray(data) ? data : isStateRecord(data) ? [data] : [];
    const found = list.find((device) => isStateRecord(device) && device.id === deviceId);
    if (found && isStateRecord(found)) return found as unknown as OwnerDeviceDto;
  }
  return undefined;
}

/**
 * Patches all relevant TanStack Query caches with an authoritative updated device DTO.
 */
export function patchAuthoritativeDeviceState(
  queryClient: QueryClient,
  updatedDevice: OwnerDeviceDto
): void {
  if (!updatedDevice || typeof updatedDevice.id !== 'number') {
    return;
  }

  replaceDeviceAcrossCaches(queryClient, updatedDevice);
}

/**
 * Projects a backend terminal SUCCESS into the Owner cache immediately. This
 * is a command-result projection (not a replacement for later state SSE/REST
 * reconciliation), and only handles known, bounded capability parameters.
 */
export function patchConfirmedCommandProjection(
  queryClient: QueryClient,
  deviceId: number,
  capabilityCode: string,
  parameters?: Record<string, unknown>,
  scope: DeviceCacheScope = {},
): OwnerDeviceDto | null {
  const current = findCachedDevice(queryClient, deviceId, scope);
  if (!current) return null;

  const statePayload = projectTerminalCommandState(current.statePayload, capabilityCode, parameters);
  if (statePayload === null) return null;
  const projected: OwnerDeviceDto = { ...current, statePayload };
  replaceDeviceAcrossCaches(queryClient, projected);
  return projected;
}

/**
 * Applies a committed realtime state/telemetry delta to the latest cached
 * OwnerDeviceDto without waiting for a second REST round trip. The full DTO
 * refresh remains useful as a background enrichment path, but visible state
 * and command predicates can react on the SSE delivery itself.
 */
export function patchAuthoritativeDeviceDelta(
  queryClient: QueryClient,
  deviceId: number,
  delta: Partial<Pick<OwnerDeviceDto, 'statePayload' | 'latestTelemetry' | 'updatedAt'>>
): OwnerDeviceDto | null {
  const current = findCachedDevice(queryClient, deviceId);
  if (!current) return null;

  const updated: OwnerDeviceDto = {
    ...current,
    ...(delta.statePayload !== undefined ? { statePayload: delta.statePayload } : {}),
    ...(delta.latestTelemetry !== undefined ? { latestTelemetry: delta.latestTelemetry } : {}),
    ...(delta.updatedAt !== undefined ? { updatedAt: delta.updatedAt } : {}),
  };
  patchAuthoritativeDeviceState(queryClient, updated);
  return updated;
}
