import type {
  RealtimeClient,
  RealtimeConnectionState,
  RealtimeEvent,
  RealtimeEventListener,
  RealtimeStateListener,
} from './realtime-client';

export class MockRealtimeClient implements RealtimeClient {
  #state: RealtimeConnectionState = 'DISCONNECTED';
  readonly #eventListeners = new Set<RealtimeEventListener>();
  readonly #stateListeners = new Set<RealtimeStateListener>();

  async connect(): Promise<void> {
    this.#setState('CONNECTING');
    await Promise.resolve();
    this.#setState('CONNECTED');
  }

  disconnect(): void {
    this.#setState('DISCONNECTED');
  }

  subscribe(listener: RealtimeEventListener): () => void {
    this.#eventListeners.add(listener);
    return () => this.#eventListeners.delete(listener);
  }

  subscribeToState(listener: RealtimeStateListener): () => void {
    this.#stateListeners.add(listener);
    listener(this.#state);
    return () => this.#stateListeners.delete(listener);
  }

  getState(): RealtimeConnectionState {
    return this.#state;
  }

  emit(event: RealtimeEvent): void {
    if (this.#state !== 'CONNECTED') return;
    for (const listener of this.#eventListeners) listener(event);
  }

  #setState(state: RealtimeConnectionState): void {
    this.#state = state;
    for (const listener of this.#stateListeners) listener(state);
  }
}

