import type {
  RealtimeClient,
  RealtimeConnectionState,
  RealtimeEventListener,
  RealtimeStateListener,
} from './realtime-client';

export class SseRealtimeClient implements RealtimeClient {
  #state: RealtimeConnectionState = 'DISCONNECTED';
  readonly #stateListeners = new Set<RealtimeStateListener>();

  constructor(readonly endpoint: string) {}

  connect(): Promise<void> {
    this.#setState('ERROR');
    return Promise.reject(new Error('SSE transport is prepared but connects in Phase 18.'));
  }

  disconnect(): void {
    this.#setState('DISCONNECTED');
  }

  subscribe(listener: RealtimeEventListener): () => void {
    void listener;
    return () => undefined;
  }

  subscribeToState(listener: RealtimeStateListener): () => void {
    this.#stateListeners.add(listener);
    listener(this.#state);
    return () => this.#stateListeners.delete(listener);
  }

  getState(): RealtimeConnectionState {
    return this.#state;
  }

  #setState(state: RealtimeConnectionState): void {
    this.#state = state;
    for (const listener of this.#stateListeners) listener(state);
  }
}
