import { RealtimeClient, RealtimeConnectionStatus } from "./RealtimeClient";
import { OwnerRealtimeEvent } from "./realtime-events";

/**
 * Simulates a realtime event stream without any actual network connections.
 * It provides methods to trigger mock events, and optionally handles simulated network failures.
 */
export class MockRealtimeClient implements RealtimeClient {
  private status: RealtimeConnectionStatus = "DISCONNECTED";
  private listeners: Set<(event: OwnerRealtimeEvent) => void> = new Set();
  private statusListeners: Set<(status: RealtimeConnectionStatus) => void> = new Set();

  private setStatus(newStatus: RealtimeConnectionStatus) {
    this.status = newStatus;
    this.statusListeners.forEach(listener => listener(this.status));
  }

  connect(): void {
    if (this.status === "CONNECTED" || this.status === "CONNECTING") return;
    this.setStatus("CONNECTING");

    // Simulate short network delay before connecting
    setTimeout(() => {
      this.setStatus("CONNECTED");
    }, 500);
  }

  disconnect(): void {
    this.setStatus("DISCONNECTED");
  }

  subscribe(listener: (event: OwnerRealtimeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getStatus(): RealtimeConnectionStatus {
    return this.status;
  }

  onStatusChange(listener: (status: RealtimeConnectionStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  /**
   * For testing and mock simulator usage: force emit an event directly into the router.
   */
  public simulateEvent(event: OwnerRealtimeEvent) {
    if (this.status !== "CONNECTED") return;
    this.listeners.forEach(listener => listener(event));
  }
  
  /**
   * Mock utility to simulate connection dropping.
   */
  public simulateDropConnection() {
    this.setStatus("RECONNECTING");
    setTimeout(() => {
      this.setStatus("CONNECTED");
    }, 3000);
  }
}
