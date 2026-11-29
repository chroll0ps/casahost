import type { Alert, DeviceInstance, HouseId, SystemHealth } from '../types/domain';

export type RealtimeConnectionState = 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'ERROR';

export type RealtimeEvent =
  | { readonly type: 'DEVICE_CHANGED'; readonly payload: DeviceInstance }
  | { readonly type: 'ALERT_CREATED'; readonly payload: Alert }
  | { readonly type: 'SYSTEM_HEALTH_CHANGED'; readonly payload: SystemHealth }
  | { readonly type: 'HOUSE_CHANGED'; readonly payload: { readonly houseId: HouseId } };

export type RealtimeEventListener = (event: RealtimeEvent) => void;
export type RealtimeStateListener = (state: RealtimeConnectionState) => void;

export interface RealtimeClient {
  connect(): Promise<void>;
  disconnect(): void;
  subscribe(listener: RealtimeEventListener): () => void;
  subscribeToState(listener: RealtimeStateListener): () => void;
  getState(): RealtimeConnectionState;
}

