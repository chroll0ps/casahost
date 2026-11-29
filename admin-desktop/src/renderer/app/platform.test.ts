// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';

import { parseRendererEnvironment } from './environment';
import { createApplicationPlatform } from './platform';
import { queryKeys } from './query-keys';
import { RepositoryError } from '../repositories/interfaces';
import { MockRealtimeClient } from '../realtime/mock-realtime-client';
import type { HouseId, RoomId, UserId } from '../types/domain';

const mockEnvironment = {
  useMockApi: true,
  enableMockRealtime: true,
  apiUrl: 'http://localhost:8080',
} as const;

describe('application platform composition', () => {
  it('parses the renderer environment without accepting secret configuration', () => {
    expect(
      parseRendererEnvironment({
        VITE_USE_MOCK_API: 'false',
        VITE_ENABLE_MOCK_REALTIME: 'true',
        VITE_API_URL: 'https://api.casahost.test',
      }),
    ).toEqual({
      useMockApi: false,
      enableMockRealtime: true,
      apiUrl: 'https://api.casahost.test',
    });
  });

  it('selects shared mock repositories and services', async () => {
    const platform = createApplicationPlatform(mockEnvironment);
    const result = await platform.services.houses.list({ page: 1, pageSize: 1 });
    expect(result.items).toHaveLength(1);
    expect(result.totalItems).toBe(2);
    expect(platform.mock).toBeDefined();
    expect(platform.realtime).toBeInstanceOf(MockRealtimeClient);
  });

  it('selects API-shaped repositories without enabling mock state', () => {
    const platform = createApplicationPlatform({ ...mockEnvironment, useMockApi: false });
    expect(platform.mock).toBeUndefined();
    expect(platform.services.roomConfigurator).toBeDefined();
  });
});

describe('structured query keys', () => {
  it('keeps identity and filters in deterministic cache keys', () => {
    const houseId = 'house-1' as HouseId;
    const roomId = 'room-1' as RoomId;
    const userId = 'user-1' as UserId;
    expect(queryKeys.house(houseId)).toEqual(['house', houseId]);
    expect(queryKeys.rooms(houseId)).toEqual(['rooms', houseId]);
    expect(queryKeys.room(roomId)).toEqual(['room', roomId]);
    expect(queryKeys.devicePermissions(userId, houseId)).toEqual([
      'device-permissions',
      userId,
      houseId,
    ]);
    expect(queryKeys.houses({ page: 1, pageSize: 20, status: 'LIVE' })).toEqual([
      'houses',
      { page: 1, pageSize: 20, status: 'LIVE' },
    ]);
  });
});

describe('mock realtime client', () => {
  it('publishes state and events only while connected', async () => {
    const client = new MockRealtimeClient();
    const states: string[] = [];
    const eventListener = vi.fn();
    client.subscribeToState((state) => states.push(state));
    client.subscribe(eventListener);
    client.emit({ type: 'HOUSE_CHANGED', payload: { houseId: 'house-1' as HouseId } });
    await client.connect();
    client.emit({ type: 'HOUSE_CHANGED', payload: { houseId: 'house-1' as HouseId } });
    expect(states).toEqual(['DISCONNECTED', 'CONNECTING', 'CONNECTED']);
    expect(eventListener).toHaveBeenCalledOnce();
  });
});

describe('repository error contract', () => {
  it('provides stable machine-readable error codes', () => {
    const error = new RepositoryError('CONFLICT', 'Duplicate record.');
    expect(error).toMatchObject({ name: 'RepositoryError', code: 'CONFLICT' });
  });
});
