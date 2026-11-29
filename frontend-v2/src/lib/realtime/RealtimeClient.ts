import { OwnerRealtimeEvent } from "./realtime-events";

export type RealtimeConnectionStatus =
  | "DISCONNECTED"
  | "CONNECTING"
  | "CONNECTED"
  | "RECONNECTING"
  | "OFFLINE"
  | "ERROR";

export interface RealtimeClient {
  connect(): Promise<void> | void;
  disconnect(): void;
  subscribe(listener: (event: OwnerRealtimeEvent) => void): () => void;
  getStatus(): RealtimeConnectionStatus;
  
  // Expose status change listener for global UI elements (e.g. status bar)
  onStatusChange(listener: (status: RealtimeConnectionStatus) => void): () => void;
}
